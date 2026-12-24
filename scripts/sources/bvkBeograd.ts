import type { OutageSource } from './OutageSource';
import type { RawOutage } from '../../src/lib/domain/outage';
import type { Provider } from '../../src/lib/domain/provider';
import { Utility } from '../../src/lib/domain/utility';
import type { BvkFeed } from '../parsing/bvkPages';
import { parseBvkFaults, parseBvkPlannedWorks } from '../parsing/bvkPages';
import { Fault } from '../registry/sourceHealth';
import { staleness } from './collectSource';
import { FeedProblems } from './feedProblems';
import { fetchText, SourceUnreachable } from './httpClient';

const FAULTS_URL = 'https://www.bvk.rs/kvarovi-na-mrezi/';
const PLANNED_URL = 'https://www.bvk.rs/planirani-radovi/';

const FAULTS_WITHIN_DAYS = 3;

// BVK's own cache keeps answering the plain address with whatever it last held: from the
// first days of October to 24 December it served the page of 29 September, marked
// `x-cache-status: STALE`, and Belgrade read "no water outages" the whole time. An address
// the cache has never seen is answered by the site itself. The rows keep the plain one.
function uncached(url: string): string {
  return `${url}?fresh=${Date.now()}`;
}

const BELGRADE_MUNICIPALITIES = [
  'beograd', 'vozdovac', 'vracar', 'grocka', 'zvezdara', 'zemun', 'lazarevac',
  'mladenovac', 'novi-beograd', 'obrenovac', 'palilula', 'rakovica',
  'savski-venac', 'sopot', 'stari-grad', 'surcin', 'cukarica', 'barajevo'
];

export class BvkBeogradSource implements OutageSource {
  readonly id = 'bvk-beograd';
  readonly utility = Utility.Water;
  readonly label = 'БВК Београд';

  readonly provider: Provider = {
    id: 'bvk-beograd',
    utility: Utility.Water,
    nameCyrillic: 'Београдски водовод',
    phone: '0800 110 011',
    url: FAULTS_URL,
    coverage: BELGRADE_MUNICIPALITIES
  };

  readonly problems = new FeedProblems();

  async collect(): Promise<RawOutage[]> {
    this.problems.start();
    const [faults, planned] = await Promise.all([
      this.read(FAULTS_URL, parseBvkFaults),
      this.read(PLANNED_URL, parseBvkPlannedWorks)
    ]);

    // A city this size has a fault every day, so an old list is a stuck copy. Planned works
    // can pause for a week and say nothing about the age of their page.
    const stale = staleness(faults, FAULTS_WITHIN_DAYS);

    if (stale) {
      this.problems.note(Fault.Frozen, `${FAULTS_URL} ${stale}`);
    }

    return [...faults, ...planned];
  }

  private async read(
    url: string,
    parse: (html: string, sourceUrl: string) => BvkFeed
  ): Promise<RawOutage[]> {
    try {
      const feed = parse(await fetchText(uncached(url)), url);

      // Its rows are missing, so the feed is reported while the rows it did yield are kept.
      feed.unreadable.forEach((problem) => this.problems.note(Fault.Parser, `${url}: ${problem}`));
      return feed.outages;
    } catch (error) {
      if (!(error instanceof SourceUnreachable)) throw error;
      this.problems.note(Fault.Unreachable, error.message);
      return [];
    }
  }
}
