import { Fault, type SourceHealth } from '../registry/sourceHealth';
import { settled, type UnknownPlaces } from '../registry/unknownPlaces';

const HOUR_MS = 60 * 60 * 1000;

// A host that does not answer is usually back within the hour, so it is reported once it
// has been gone for a day. Every other fault stays until somebody looks at it.
const PATIENCE_MS = 24 * HOUR_MS;

// One late or dropped slot is GitHub being GitHub. Four in a row is the Worker not asking.
const TOLERATED_MISSED_SLOTS = 3;

// A problem is dropped from the list a day after it was last seen. Some of these hosts
// come and go hourly, and without this each return would close the issue and each
// disappearance open another, which is the stream of mail this replaces.
const COOLDOWN_MS = 24 * HOUR_MS;

export interface Problem {
  key: string;
  title: string;
  detail: string;
  advice: string;
}

export interface TrackedProblem extends Problem {
  since: string;
  lastSeen: string;
}

const FAULT_TITLES: Record<Fault, string> = {
  [Fault.Unreachable]: 'does not answer',
  [Fault.Frozen]: 'serves an old copy of its page',
  [Fault.Parser]: 'can no longer be parsed',
  [Fault.Silent]: 'stopped yielding announcements'
};

const FAULT_ADVICE: Record<Fault, string> = {
  [Fault.Unreachable]: 'Open the address in a browser. If the site moved, update the source.',
  [Fault.Frozen]: 'Compare the page in a browser with what the collector gets; a cache on their side is the usual cause.',
  [Fault.Parser]: 'The page changed shape. Capture it with `npm run fixtures` and fix the parser.',
  [Fault.Silent]: 'Compare the page with the parser. If the utility really has nothing, set `silenceIsExpected` on the source.'
};

export function sourceProblems(
  health: SourceHealth,
  labels: ReadonlyMap<string, string>,
  now: Date
): Problem[] {
  return Object.entries(health).flatMap(([id, run]) => {
    if (!run.unreadable?.length) {
      return [];
    }

    const fault = run.fault ?? Fault.Unreachable;
    const since = Date.parse(run.unreadableSince ?? now.toISOString());

    if (fault === Fault.Unreachable && now.getTime() - since < PATIENCE_MS) {
      return [];
    }

    return [
      {
        key: `source:${id}`,
        title: `${labels.get(id) ?? id} ${FAULT_TITLES[fault]}`,
        detail: `${run.unreadable[0]} — last read ${run.lastReadAt ?? 'never'}`,
        advice: FAULT_ADVICE[fault]
      }
    ];
  });
}

export function scheduleProblems(missedSlots: number): Problem[] {
  if (missedSlots <= TOLERATED_MISSED_SLOTS) {
    return [];
  }

  return [
    {
      key: 'schedule',
      title: 'Collection is not running on schedule',
      detail: `${missedSlots} collection slots passed before this run`,
      advice:
        'The Worker is not starting this workflow, most likely because its GitHub token ' +
        'expired. README "The Worker\'s GitHub token" says how to replace it.'
    }
  ];
}

/** `failed` names the jobs of this run that did not work. */
export function runProblems(failed: string[], runUrl: string): Problem[] {
  return failed.length === 0
    ? []
    : [
        {
          key: 'run',
          title: 'The collection itself fails',
          detail: `${failed.join(', ')} failed in ${runUrl}`,
          advice: 'The site keeps serving the last good collection. The log of that job says why.'
        }
      ];
}

/** `outcome` is GitHub's word for how the sending step ended; empty on a push, which sends none. */
export function deliveryProblems(outcome: string): Problem[] {
  return outcome === 'failure'
    ? [
        {
          key: 'delivery',
          title: 'Notifications could not be sent',
          detail: 'the sending step failed; what did not go out is tried again on the next run',
          advice: 'See the "Send notifications" step of the latest run, and whether the Worker answers.'
        }
      ]
    : [];
}

const MS_PER_DAY = 24 * HOUR_MS;
const NAG_DAYS = 3;

// A name no register knows is a place to map by hand or a misspelling to forgive, and its
// outages sit on a page of their own until then. Only while it is still arriving: BVK wrote
// "Чикарица" for one afternoon, and there was nothing to fix by the evening.
export function placeProblems(places: UnknownPlaces, today: string): Problem[] {
  const daysSince = (date: string) => Math.round((Date.parse(today) - Date.parse(date)) / MS_PER_DAY);

  return Object.values(places)
    .filter((place) => !settled(place.branch, place.municipality))
    .filter((place) => daysSince(place.lastSeen) < 1 && daysSince(place.firstSeen) < NAG_DAYS)
    .map((place) => ({
      key: `place:${place.branch}/${place.municipality}`,
      title: `Unknown place "${place.municipality}" (${place.branch})`,
      detail: `first seen ${place.firstSeen} in ${place.sourceUrl}`,
      advice: 'Map it in the parser that produced it or in `scripts/registry/seedCities.ts`.'
    }));
}

/** What is open after this run, and which of it nobody has been told about yet. */
export function track(
  known: TrackedProblem[],
  found: Problem[],
  now: Date
): { open: TrackedProblem[]; fresh: TrackedProblem[] } {
  const at = now.toISOString();
  const byKey = new Map(known.map((problem) => [problem.key, problem]));

  const current = found.map((problem) => ({
    ...problem,
    since: byKey.get(problem.key)?.since ?? at,
    lastSeen: at
  }));

  const seen = new Set(current.map(({ key }) => key));
  const cooling = known.filter(
    ({ key, lastSeen }) => !seen.has(key) && now.getTime() - Date.parse(lastSeen) < COOLDOWN_MS
  );

  return {
    open: [...current, ...cooling].sort((left, right) => left.since.localeCompare(right.since)),
    fresh: current.filter(({ key }) => !byKey.has(key))
  };
}

const STATE = /<!-- state:(.*?) -->/s;

function cell(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
}

export function describeProblems(open: TrackedProblem[], owner: string): string {
  const rows = open.map(
    ({ title, detail, since, advice }) =>
      `| ${cell(title)} | ${since.slice(0, 16).replace('T', ' ')} UTC | ${cell(detail)} | ${cell(advice)} |`
  );

  return [
    `@${owner}, the outage collector needs a look. The site stays up: cities behind a failed`,
    'source say their data is unverified instead of "no outages".',
    '',
    '| Problem | Since | Detail | What to do |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    'Kept up to date by `scripts/ci/reportHealth.ts` on every run. A comment is added only',
    'for a new problem, and the issue closes itself a day after the last one is gone.',
    '',
    // An issue body is Markdown, and "--" inside a comment would end it.
    `<!-- state:${JSON.stringify(open).replace(/--/g, '\\u002d\\u002d')} -->`
  ].join('\n');
}

export function problemsIn(body: string): TrackedProblem[] {
  try {
    return JSON.parse(body.match(STATE)?.[1] ?? '[]') as TrackedProblem[];
  } catch {
    return [];
  }
}
