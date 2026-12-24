import type { OutageSource } from './OutageSource';
import type { RawOutage } from '../../src/lib/domain/outage';
import type { Provider } from '../../src/lib/domain/provider';
import { Utility } from '../../src/lib/domain/utility';
import { calendarDate } from '../parsing/dates';
import { NOMINATIVE } from '../parsing/serbianPlaces';
import { parseWaterProse } from '../parsing/waterProse';
import { fetchPosts, readAnnouncements } from './wordPressPosts';

const ENDPOINT = 'https://www.vodovodpa.rs/wp-json/wp/v2/posts';
const OUTAGES_CATEGORY = 7;
const POSTS = 15;
const TITLE_DATE = /(\d{1,2})[./](\d{1,2})[./](\d{4})/;

export class VodovodPancevoSource implements OutageSource {
  readonly id = 'jkp-vodovod-pancevo';
  readonly utility = Utility.Water;
  readonly label = 'ЈКП Водовод и канализација Панчево';

  readonly provider: Provider = {
    id: 'jkp-vodovod-pancevo',
    utility: Utility.Water,
    nameCyrillic: 'Водовод Панчево',
    phone: '013 318 220',
    url: 'https://www.vodovodpa.rs/',
    coverage: ['pancevo']
  };

  async collect(): Promise<RawOutage[]> {
    const posts = await fetchPosts(ENDPOINT, OUTAGES_CATEGORY, POSTS);

    return readAnnouncements(posts, 'Панчево', (post) => {
      const match = post.title.rendered.match(TITLE_DATE);
      const statedDate = match
        ? calendarDate(Number(match[3]), Number(match[2]), Number(match[1])) ?? undefined
        : undefined;

      return parseWaterProse(post.content.rendered, post.date, post.link, {
        city: 'Панчево',
        nominative: NOMINATIVE,
        statedDate
      });
    });
  }
}
