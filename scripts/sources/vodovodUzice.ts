import type { OutageSource } from './OutageSource';
import type { RawOutage } from '../../src/lib/domain/outage';
import type { Provider } from '../../src/lib/domain/provider';
import { Utility } from '../../src/lib/domain/utility';
import { parseUziceNotice, readUziceArticle, uziceArticlePaths } from '../parsing/vodovodUzice';
import { isoDate } from '../time/serbianDate';
import { fetchText } from './httpClient';
import { readAnnouncements } from './wordPressPosts';

const SITE = 'https://www.vodovod-ue.co.rs';
// Its pages for faults and for planned works have stood still since 2024; both are written
// among the news. The list shows an article's first line, so each one has to be opened.
const NEWS_PAGE = `${SITE}/vesti/aktuelnosti_1`;
const NEWEST = 5;

export class VodovodUziceSource implements OutageSource {
  readonly id = 'jkp-vodovod-uzice';
  readonly utility = Utility.Water;
  readonly label = 'ЈКП Водовод Ужице';
  // From mid-August to mid-December 2026 it announced nothing. A page that changed under the
  // parser is not mistaken for such a pause: one without articles or dates fails the source.
  readonly silenceIsExpected = true;

  readonly provider: Provider = {
    id: 'jkp-vodovod-uzice',
    utility: Utility.Water,
    nameCyrillic: 'Водовод Ужице',
    phone: '0800 313 100',
    url: `${SITE}/`,
    coverage: ['uzice']
  };

  async collect(): Promise<RawOutage[]> {
    const paths = uziceArticlePaths(await fetchText(NEWS_PAGE)).slice(0, NEWEST);
    const links = paths.map((path) => `${SITE}${path}`);
    const pages = await Promise.all(links.map(fetchText));
    let postedAt = isoDate(0);

    const posts = pages.map((page, index) => {
      const article = readUziceArticle(page, postedAt);
      postedAt = article.postedAt;

      return {
        link: links[index],
        date: postedAt,
        title: { rendered: article.title },
        content: { rendered: article.content }
      };
    });

    return readAnnouncements(posts, 'Ужице', (post) =>
      parseUziceNotice(post.title.rendered, post.content.rendered, post.date, post.link)
    );
  }
}
