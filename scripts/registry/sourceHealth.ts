import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isoDate } from '../time/serbianDate';

const HEALTH_PATH = 'static/data/sources.json';
const OVERRIDE = 'ALLOW_EMPTY_SOURCES';

// Why a source could not be taken at its word. A host that will not answer usually comes
// back on its own; the other three do not, and need somebody to look.
export const Fault = {
  Unreachable: 'unreachable',
  /** Answers with a copy that stopped being updated. */
  Frozen: 'frozen',
  /** The parser threw: the page changed shape. */
  Parser: 'parser',
  /** Read without trouble and yielded nothing, where it always yielded something. */
  Silent: 'silent'
} as const;

export type Fault = (typeof Fault)[keyof typeof Fault];

export interface SourceRun {
  entries: number;
  lastNonEmpty: string | null;
  unreadable?: string[];
  fault?: Fault;
  unreadableSince?: string;
  lastComplete?: string | null;
  lastReadAt?: string | null;
  readableEntries?: number | null;
}

export type SourceHealth = Record<string, SourceRun>;

export async function readSourceHealth(): Promise<SourceHealth> {
  try {
    return JSON.parse(await readFile(HEALTH_PATH, 'utf-8')) as SourceHealth;
  } catch {
    return {};
  }
}

export async function writeSourceHealth(health: SourceHealth): Promise<void> {
  await mkdir(dirname(HEALTH_PATH), { recursive: true });
  await writeFile(HEALTH_PATH, `${JSON.stringify(health, null, 2)}\n`, 'utf-8');
}

// `lastComplete` is the last run that read every feed this source has. It stands still
// while a feed is unreadable, so the record says how long the gap has been there rather
// than only that today's run found nothing there.
//
// Recorded as a calendar day, not an instant. The question these fields answer is how
// many days a feed has been silent, and at an hourly schedule a timestamp any finer
// rewrote all thirty-six of them every run — commits whose whole content was the clock
// moving, on a dataset that is committed back to the repository each time.
export function record(
  previous: SourceHealth,
  sourceId: string,
  entries: number,
  unreadable: string[] = [],
  readAt: Date = new Date(),
  fault: Fault = Fault.Unreachable
): SourceRun {
  const now = isoDate(0);
  const before = previous[sourceId];
  const lastNonEmpty = entries > 0 ? now : before?.lastNonEmpty ?? null;

  if (unreadable.length === 0) {
    return {
      entries,
      lastNonEmpty,
      lastComplete: now,
      lastReadAt: readAt.toISOString(),
      readableEntries: entries
    };
  }

  return {
    entries,
    lastNonEmpty,
    unreadable,
    fault,
    unreadableSince: before?.unreadableSince ?? readAt.toISOString(),
    lastComplete: before?.lastComplete ?? null,
    lastReadAt: before?.lastReadAt ?? null,
    readableEntries: lastReadableCount(before)
  };
}

// Older records still carry the last readable count when their last run was readable.
function lastReadableCount(run: SourceRun | undefined): number | null {
  if (run === undefined) {
    return null;
  }

  if (run.readableEntries !== undefined) {
    return run.readableEntries;
  }

  return run.unreadable?.length ? null : run.entries;
}

/**
 * A source that has produced entries before and now produces none is far more likely to be
 * a broken parser than a genuinely quiet day. Taking it at its word would tell its readers
 * their water is on, which is the worst way for this site to be wrong.
 *
 * Compared with the last run that *read* the source: an unreadable run records nothing, and
 * measured against that a parser broken in the meantime passed unchallenged.
 *
 * Sources that only speak up when something happens are exempt: for them a silent run is
 * the ordinary case.
 */
export function regressionOf(
  before: SourceRun | undefined,
  entries: number,
  silenceIsExpected = false
): string | null {
  const last = lastReadableCount(before) ?? 0;

  return entries === 0 && last > 0 && !silenceIsExpected
    ? `returned 0 entries, previously ${last}`
    : null;
}

export function isOverridden(): boolean {
  return process.env[OVERRIDE] === '1';
}
