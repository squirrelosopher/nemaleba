import type { OutageSource } from './OutageSource';
import type { RawOutage } from '../../src/lib/domain/outage';
import type { Provider } from '../../src/lib/domain/provider';
import { Utility } from '../../src/lib/domain/utility';
import type { BvkFeed } from '../parsing/bvkPages';
import { parseBvkFaults, parseBvkPlannedWorks } from '../parsing/bvkPages';
import { fetchText, SourceUnreachable } from './httpClient';

const FAULTS_URL = 'https://www.bvk.rs/kvarovi-na-mrezi/';
const PLANNED_URL = 'https://www.bvk.rs/planirani-radovi/';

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

  private unreadable: string[] = [];

  unreadableFeeds(): string[] {
    return this.unreadable;
  }

  async collect(): Promise<RawOutage[]> {
    this.unreadable = [];
    const [faults, planned] = await Promise.all([
      this.read(FAULTS_URL, parseBvkFaults),
      this.read(PLANNED_URL, parseBvkPlannedWorks)
    ]);

    return [...faults, ...planned];
  }

  private async read(
    url: string,
    parse: (html: string, sourceUrl: string) => BvkFeed
  ): Promise<RawOutage[]> {
    try {
      const feed = parse(await fetchText(url), url);

      // A toggle that lists outages and yields none means the markup changed. Its rows are
      // missing, so the feed is reported unreadable while the rows it did yield are kept.
      this.unreadable.push(...feed.unreadable.map((problem) => `${url}: ${problem}`));
      return feed.outages;
    } catch (error) {
      if (!(error instanceof SourceUnreachable)) throw error;
      this.unreadable.push(error.message);
      return [];
    }
  }
}
