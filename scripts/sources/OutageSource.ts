import type { RawOutage } from '../../src/lib/domain/outage';
import type { Provider } from '../../src/lib/domain/provider';
import type { Utility } from '../../src/lib/domain/utility';
import type { FeedProblems } from './feedProblems';

export interface OutageSource {
  readonly id: string;
  readonly utility: Utility;
  readonly label: string;
  readonly provider: Provider;
  readonly silenceIsExpected?: boolean;

  // How recent the newest announcement of a utility this busy has to be. Older than this,
  // the page is a stuck copy rather than a quiet week. Left out for towns that really can
  // go weeks without one; the New Year break is why none of these is under four days.
  readonly newestWithinDays?: number;

  collect(): Promise<RawOutage[]>;

  // Sources that read more than one feed say here which they could not read, so a region
  // falling out is visible instead of hiding inside the source's own total.
  readonly problems?: FeedProblems;

  // A national source can narrow a failed feed to the distribution branches it serves.
  // `null`, and sources without this method, mean the whole provider coverage is unknown.
  unreadableBranches?(): string[] | null;
}
