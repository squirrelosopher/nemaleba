import type { RawOutage } from '../../src/lib/domain/outage';
import { announcementAsText } from '../parsing/unparsedAnnouncement';
import { fetchJson } from './httpClient';
import { warn } from './sourceLog';

export interface WordPressPost {
  link: string;
  date: string;
  title: { rendered: string };
  content: { rendered: string };
}

const FIELDS = 'link,date,title,content';

// The failure is raised rather than logged. Swallowing it returned an empty list, which
// is indistinguishable from a feed that had nothing to say -- so Niš answering 403 to the
// collector's user agent read as "the parser stopped working" and refused to publish the
// other seventeen sources with it.
export async function fetchPosts(
  endpoint: string,
  category: number,
  perPage: number
): Promise<WordPressPost[]> {
  const url = `${endpoint}?categories=${category}&per_page=${perPage}&_fields=${FIELDS}`;

  return await fetchJson<WordPressPost[]>(url);
}

/**
 * Reads each post with the source's own parser and falls back to the announcement's own
 * words when that yields nothing from a post that says somebody has no water. The fallback
 * is logged, because it means there is a wording the parser should learn.
 */
export function readAnnouncements(
  posts: WordPressPost[],
  city: string,
  parse: (post: WordPressPost) => RawOutage[]
): RawOutage[] {
  return posts.flatMap((post) => {
    const rows = parse(post);

    if (rows.length > 0) {
      return rows;
    }

    const asText = announcementAsText({
      city,
      title: post.title.rendered,
      content: post.content.rendered,
      postedAt: post.date,
      sourceUrl: post.link
    });

    if (asText.length > 0) {
      warn(`  shown as text, parser found nothing in ${post.link}`);
    }

    return asText;
  });
}
