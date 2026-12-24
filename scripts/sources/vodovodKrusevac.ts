import type { OutageSource } from './OutageSource';
import type { RawOutage } from '../../src/lib/domain/outage';
import type { Provider } from '../../src/lib/domain/provider';
import { Utility } from '../../src/lib/domain/utility';
import { parseKrusevacNotice } from '../parsing/vodovodKrusevac';
import { fetchJson } from './httpClient';
import { readAnnouncements } from './wordPressPosts';

// What the page below draws its notices from. It answers with every notice since the site
// was made, newest first, and takes no limit.
const NOTICES = 'https://vodovodks.rs/api/info-servis';
const NOTICES_PAGE = 'https://vodovodks.rs/sr/informations/info-servis';
const NEWEST = 30;

interface Notice {
  date: string;
  content: string;
}

export class VodovodKrusevacSource implements OutageSource {
  readonly id = 'jkp-vodovod-krusevac';
  readonly utility = Utility.Water;
  readonly label = 'ЈКП Водовод Крушевац';
  // It writes nearly every day; the longest gap of the last year was five days.
  readonly newestWithinDays = 10;

  readonly provider: Provider = {
    id: 'jkp-vodovod-krusevac',
    utility: Utility.Water,
    nameCyrillic: 'Водовод Крушевац',
    phone: '0800 303 037',
    url: 'https://vodovodks.rs/',
    coverage: ['krusevac']
  };

  async collect(): Promise<RawOutage[]> {
    const notices = await fetchJson<Notice[]>(NOTICES);
    const posts = notices.slice(0, NEWEST).map(({ date, content }) => ({
      link: NOTICES_PAGE,
      date,
      title: { rendered: '' },
      content: { rendered: content }
    }));

    return readAnnouncements(posts, 'Крушевац', (post) =>
      parseKrusevacNotice(post.content.rendered, post.date, post.link)
    );
  }
}
