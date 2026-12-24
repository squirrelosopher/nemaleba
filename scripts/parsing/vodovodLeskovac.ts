import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { collapseWhitespace, decodeEntities, stripTags } from './html';
import { announcedDays, isoDateIn, onEachDay } from './dates';
import { mentionsInterruption } from './interruption';
import { streetsWithNumbers } from './sentences';
import { timeWindowIn } from './timeWindow';
import { splitStreetList } from './waterInterruption';

const CITY = 'Лесковац';
const REGION = /<!--\s*NOVA SAOPSTENJA BEGIN\s*-->([\s\S]*?)<!--\s*NOVA SAOPSTENJA END\s*-->/i;
const SECTION = /<h3\b[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3\b|$)/gi;
const POSTED_DATE = /class=['"]dateandcategories['"][^>]*>([\s\S]*?)<\/div>/i;
// The office's editor leaves "<p style=\"...\"></p><li>..." behind, so the notice is as often
// outside the paragraphs as in them. Read from the paragraphs alone, the fault of 24
// December came out empty and Leskovac was shown without one.
const DATE_LINE = /<div\s+class=['"]dateandcategories['"][^>]*>[\s\S]*?<\/div>/i;
const LINE_END = /<\/li>|<br\s*\/?>/gi;
// The list comes as lines, streets and settlements alike:
//   -у улици Задарској и Лазе Латаревића, тј. западном делу насељу "Стара сточна пијаца".
//   -у насељу Прибој и Залужње
const LISTED_LINE = /^[-–•]\s*(?:у\s+)?(?:делу\s+)?(?:улиц\p{L}*|насељ\p{L}*|сел\p{L}*)\s*:?\s*(.+)$/iu;
const EXPLANATION = /,?\s*(?:тј\.|односно).*$/iu;
const STREET_LIST = /улице\s*:?\s*(.+?)(?:\.|$)/i;
const EMERGENCY = /квар|хавариј|оштећењ/i;
const MAX_NOTE_LENGTH = 500;

function text(html: string): string {
  return collapseWhitespace(decodeEntities(stripTags(html)));
}

function bodyOf(section: string): string {
  return linesOf(section).join(' ');
}

function linesOf(section: string): string[] {
  return section
    .replace(DATE_LINE, ' ')
    .replace(LINE_END, '\n')
    .split('\n')
    .map((line) => text(line).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function streetsIn(section: string): string[] {
  const listed = linesOf(section).flatMap((line) => line.match(LISTED_LINE)?.[1] ?? []);
  const lists =
    listed.length > 0
      ? listed.map((line) => line.replace(EXPLANATION, ''))
      : [bodyOf(section).match(STREET_LIST)?.[1] ?? ''];

  return lists.flatMap((list) => streetsWithNumbers(list, splitStreetList));
}

export function parseLeskovacNotices(page: string, sourceUrl: string): RawOutage[] {
  const region = page.match(REGION)?.[1] ?? '';

  return [...region.matchAll(SECTION)].flatMap((section) => {
    const body = bodyOf(section[2]);

    if (!mentionsInterruption(body)) {
      return [];
    }

    const posted = isoDateIn(text(section[2].match(POSTED_DATE)?.[1] ?? ''));

    // Every notice is dated by the office. One that is not means the page changed shape
    // under the parser, which has to fail loudly rather than drop the notice.
    if (!posted) {
      throw new Error(`Leskovac notice without a date: "${body.slice(0, 60)}"`);
    }

    return onEachDay(announcedDays([body], posted), {
      utility: Utility.Water,
      kind: EMERGENCY.test(body) ? OutageKind.Emergency : OutageKind.Planned,
      cityNameCyrillic: CITY,
      branchCyrillic: CITY,
      areaLabel: CITY,
      time: timeWindowIn(body),
      streets: streetsIn(section[2]),
      reason: null,
      note: body.slice(0, MAX_NOTE_LENGTH),
      sourceUrl
    });
  });
}
