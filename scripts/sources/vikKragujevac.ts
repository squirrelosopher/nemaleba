import type { OutageSource } from './OutageSource';
import type { RawOutage } from '../../src/lib/domain/outage';
import type { Provider } from '../../src/lib/domain/provider';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { Fault } from '../registry/sourceHealth';
import { parseVikAnnouncement } from '../parsing/vikAnnouncement';
import { fetchPosts } from './wordPressPosts';
import { FeedProblems } from './feedProblems';
import { SourceUnreachable } from './httpClient';

const ENDPOINT = 'https://jkpvik-kg.com/wp-json/wp/v2/posts';
const POSTS_PER_CATEGORY = 20;

const CATEGORY_KINDS: Array<{ category: number; kind: OutageKind }> = [
  { category: 1, kind: OutageKind.Planned },
  { category: 3, kind: OutageKind.Emergency }
];

export class VikKragujevacSource implements OutageSource {
  readonly id = 'jkp-vik-kragujevac';
  readonly utility = Utility.Water;
  readonly label = 'ЈКП Водовод и канализација Крагујевац';
  readonly newestWithinDays = 10;

  readonly provider: Provider = {
    id: 'jkp-vik-kragujevac',
    utility: Utility.Water,
    nameCyrillic: 'Водовод Крагујевац',
    phone: '0800 009 008',
    url: 'https://jkpvik-kg.com/iskljucenja/',
    coverage: ['kragujevac']
  };

  // Two categories, planned and emergency, and one of them refusing says nothing about
  // the other. This is the largest water source on the site, so what can be read is kept
  // and what cannot is reported, rather than the pair being abandoned together.
  readonly problems = new FeedProblems();

  async collect(): Promise<RawOutage[]> {
    this.problems.start();

    const batches = await Promise.all(
      CATEGORY_KINDS.map(({ category, kind }) => this.collectCategory(category, kind))
    );

    return batches.flat();
  }

  private async collectCategory(category: number, kind: OutageKind): Promise<RawOutage[]> {
    try {
      const posts = await fetchPosts(ENDPOINT, category, POSTS_PER_CATEGORY);

      return posts.flatMap((post) =>
        parseVikAnnouncement(post.title.rendered, post.content.rendered, post.date, kind, post.link)
      );
    } catch (error) {
      if (!(error instanceof SourceUnreachable)) throw error;
      this.problems.note(Fault.Unreachable, `category ${category}: ${error.message}`);
      return [];
    }
  }
}
