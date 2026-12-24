import type { RawOutage } from '../../src/lib/domain/outage';
import { Fault } from '../registry/sourceHealth';
import { isoDate } from '../time/serbianDate';
import { SourceUnreachable } from './httpClient';
import type { OutageSource } from './OutageSource';
import { captured } from './sourceLog';

export interface SourceRunResult {
  source: OutageSource;
  outages: RawOutage[];
  lines: string[];
  // Why this source cannot be taken at its word this run, or empty when it can.
  unreadable: string[];
  fault: Fault | null;
  branches: string[] | null;
}

// Never throws. A source that fails costs the cities it covers their certainty for this
// run, and they are told so; it does not cost the rest of the country its page. A parser
// error used to stop the publish, which left every reader in Serbia on old data over one
// town's changed markup.
export async function collectFrom(source: OutageSource): Promise<SourceRunResult> {
  try {
    const { result: outages, lines } = await captured(() => source.collect());
    const unreadable = source.problems?.reasons() ?? [];

    if (unreadable.length > 0) {
      return {
        source,
        outages,
        lines,
        unreadable,
        fault: source.problems?.worst() ?? Fault.Unreachable,
        branches: source.unreadableBranches?.() ?? null
      };
    }

    const frozen = frozenSince(source, outages);

    return {
      source,
      outages,
      lines,
      unreadable: frozen ? [frozen] : [],
      fault: frozen ? Fault.Frozen : null,
      branches: null
    };
  } catch (error) {
    const unreachable = error instanceof SourceUnreachable;
    const message = error instanceof Error ? error.message : String(error);
    const reason = unreachable ? message : `parser failed: ${message}`;

    return {
      source,
      outages: [],
      lines: [`  ${unreachable ? 'unreadable' : 'PARSER FAILED'}: ${message}`],
      unreadable: [reason],
      fault: unreachable ? Fault.Unreachable : Fault.Parser,
      branches: null
    };
  }
}

/**
 * Whether it is this machine that has no network, in which case the site already being served
 * is better than one that knows nothing. It used to be enough that half of the sources failed.
 * On 24 December a firewall ten of the waterworks share turned one run away, an eleventh timed
 * out, and the electricity of the whole country, read without trouble, was not published.
 */
export function cutOff(runs: SourceRunResult[]): boolean {
  return runs.every(({ fault, outages }) => fault === Fault.Unreachable && outages.length === 0);
}

// A source of one feed; those of several judge each feed themselves, since a fresh one would
// vouch here for a frozen one beside it.
function frozenSince(source: OutageSource, outages: RawOutage[]): string | null {
  return source.newestWithinDays === undefined ? null : staleness(outages, source.newestWithinDays);
}

/**
 * BVK's cache served its page of 29 September until 24 December. It answered 200, it
 * parsed, it gave thirteen rows every hour, and every check was green, while Belgrade was
 * told for three months that it had no water outages. The one thing wrong was its age.
 */
export function staleness(outages: RawOutage[], days: number): string | null {
  if (outages.length === 0) {
    return null;
  }

  const newest = outages.reduce((latest, { date }) => (date > latest ? date : latest), '');

  return newest < isoDate(-days)
    ? `answers, but its newest announcement is from ${newest}`
    : null;
}
