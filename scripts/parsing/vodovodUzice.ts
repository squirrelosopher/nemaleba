import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { toCyrillic } from '../../src/lib/text/serbianScript';
import { announcedDays, calendarDate, onEachDay } from './dates';
import { stripTags, textOf } from './html';
import { sentencesOf } from './sentences';
import { timeWindowIn } from './timeWindow';
import { placesListed } from './waterInterruption';

const CITY = 'Ужице';
const ARTICLE_LINK = /<h2\b[^>]*>\s*<a\s+href="(\/vesti\/aktuelnosti_1\/[^"]+)"/gi;
const ARTICLE = /<article\b[^>]*blog-single-post[^>]*>([\s\S]*?)<\/article>/i;
const HEADING = /<h2\b[^>]*>([\s\S]*?)<\/h2>/i;
const POST_META = /<div class="post-meta">[\s\S]*?<\/div>/i;
// The page dates an article by its day and its month and leaves the year out.
const POSTED = /<span class="day">\s*(\d{1,2})\s*<\/span>\s*<span class="month">\s*(\p{L}{3})/iu;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const LINE_END = /<\/(?:p|div|li)>/gi;
const WITHOUT_WATER = /без\s+воде\s+(?:(?:ће\s+)?(?:бити|остати)|су(?:\s+остали)?)\s+/iu;
// What follows the list: where the tanks stand, what may change, who is on the way. Whole
// words, since "радови" alone ended the list inside "Мијаила Радовића".
const LIST_END =
  /(?:^|\s)(?=(?:цистерн[аеу]|напомена|повремени\s+прекиди|екипе|постављен[аео]|с\s+поштовањем|за\s+(?:све|сво)\s+време|остали\s+потрошачи|очекује(?:мо)?|стабилизација|планирани|радови|молимо|моле|хвала)(?!\p{L}))/iu;
const WHO = /^(?:(?:потрошачи|корисници|следећ\p{L}+|у|и\s+то|дел\p{L}+\s+следећ\p{L}+|улиц(?:а|е|и|ама)|ул\.)\s*:?\s+)+/iu;
// "у Улици Градској": the street is Градска.
const LOCATIVE_STREET = /(?<=улици\s+)(\p{Lu}\p{L}+)ој(?!\p{L})/giu;
// "Повремени прекиди за време извођења радова су могући и у следећим улицама: 1. ..."
const POSSIBLE = /повремени\s+прекиди[\s\S]*?могући/iu;
const EMERGENCY = /квар|хавариј|оштећењ|пуцањ/iu;

export interface UziceArticle {
  title: string;
  content: string;
  postedAt: string;
}

/** The articles of the news page, newest first. A page that lists none is not that page. */
export function uziceArticlePaths(newsPage: string): string[] {
  const paths = [...newsPage.matchAll(ARTICLE_LINK)].map(([, path]) => path);

  if (paths.length === 0) {
    throw new Error('Užice: the news page lists no articles');
  }

  return paths;
}

/** `noLaterThan` is the day of the article above it on the page, or today for the first. */
export function readUziceArticle(page: string, noLaterThan: string): UziceArticle {
  const article = page.match(ARTICLE)?.[1] ?? '';
  const heading = article.match(HEADING);
  const postedAt = postedOn(article, noLaterThan);

  if (!heading || !postedAt) {
    throw new Error('Užice: an article without a heading or a date');
  }

  const body = article.slice((heading.index ?? 0) + heading[0].length).replace(POST_META, '');

  return { title: textOf(heading[1]), content: body, postedAt };
}

// The latest year that does not put the article after `noLaterThan`.
function postedOn(article: string, noLaterThan: string): string | null {
  const [, day, monthName] = article.match(POSTED) ?? [];
  const month = MONTHS.indexOf(monthName?.toLowerCase()) + 1;
  const year = Number(noLaterThan.slice(0, 4));

  return (
    [year, year - 1]
      .map((candidate) => calendarDate(candidate, month, Number(day)))
      .find((date) => date !== null && date <= noLaterThan) ?? null
  );
}

export function parseUziceNotice(
  title: string,
  content: string,
  postedAt: string,
  sourceUrl: string
): RawOutage[] {
  const heading = toCyrillic(textOf(title));
  const body = toCyrillic(stripTags(content.replace(LINE_END, '\n')))
    .replace(/[^\S\n]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
  const cut = body.match(WITHOUT_WATER);

  if (!cut) {
    return [];
  }

  const lead = sentencesOf(body.slice(0, cut.index)).at(-1) ?? '';
  const rest = body.slice((cut.index ?? 0) + cut[0].length);
  const list = rest.split(LIST_END)[0];
  const said = `${lead} ${cut[0]}${list}`.replace(/\s+/g, ' ').trim();
  const days = announcedDays([said, heading, body], postedAt, `${heading} ${said}`);
  const shared = {
    utility: Utility.Water,
    kind: EMERGENCY.test(`${heading} ${lead}`) ? OutageKind.Emergency : OutageKind.Planned,
    cityNameCyrillic: CITY,
    branchCyrillic: CITY,
    areaLabel: CITY,
    time: timeWindowIn(lead),
    reason: null,
    sourceUrl
  };
  const possible = possibleInterruptions(rest);

  return [
    ...onEachDay(days, { ...shared, streets: streetsIn(list), note: said }),
    // Streets that may lose water and may not are given in the utility's words, and not
    // among those that will.
    ...(possible ? onEachDay(days, { ...shared, streets: [], note: possible }) : [])
  ];
}

function possibleInterruptions(text: string): string | null {
  const start = text.match(POSSIBLE)?.index;

  if (start === undefined) {
    return null;
  }

  const [opening, ...rest] = text.slice(start).split(/(?<=могући)/iu);

  return `${opening}${rest.join('').split(LIST_END)[0]}`.replace(/\s+/g, ' ').trim();
}

function streetsIn(list: string): string[] {
  const places = numberedItems(list) ?? proseItems(list);

  return places
    .map((place) =>
      `${place.replace(/\s+/g, ' ').trim()} `
        .replace(LOCATIVE_STREET, '$1а')
        .replace(WHO, '')
        .replace(/[.,;:\s]+$/, '')
    )
    .filter(Boolean);
}

// "1.Војвођанска- од раскрснице ... до броја 80 2.Миладина Прљевића": an item opens with the
// number that is next in turn, so a house number or an ordinal does not open one.
function numberedItems(list: string): string[] | null {
  const openings: { from: number; to: number }[] = [];

  for (;;) {
    const searchFrom = openings.at(-1)?.to ?? 0;
    const opening = list
      .slice(searchFrom)
      .match(new RegExp(`(?:^|\\s)${openings.length + 1}\\.\\s*(?=\\p{L})`, 'u'));

    if (!opening) {
      break;
    }

    const from = searchFrom + (opening.index ?? 0);
    openings.push({ from, to: from + opening[0].length });
  }

  return openings.length > 1
    ? openings.map(({ to }, index) => list.slice(to, openings[index + 1]?.from))
    : null;
}

function proseItems(list: string): string[] {
  const listed = /:\s*\n/.test(list) ? list.split('\n') : [sentencesOf(list.replace(/\n/g, ' '))[0] ?? ''];

  return listed.flatMap(placesListed);
}
