import type { RawOutage, TimeWindow } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { municipalitiesOf } from '../registry/cityRollup';
import { clock, isoDateIn } from './dates';
import { collapseWhitespace, decodeEntities, stripTags } from './html';
import { timeWindowIn } from './timeWindow';

const BRANCH = 'Београд';
const POSTPONED = /одложен/i;
const NO_WORKS = /нема\s/i;

const TOGGLE = /data-title="([^"]+)"[\s\S]*?class='toggle_content[^']*'[^>]*>([\s\S]*?)<\/div><\/div>/g;
const LIST_ITEM = /<li[^>]*>\s*<strong[^>]*>([^<]+?)\s*:?\s*<\/strong>\s*:?\s*([\s\S]*?)<\/li>/g;
const ANY_LIST_ITEM = /<li[\s>]/i;

// The fault list is cut into sections by <h1> headings, most of them empty. Only one with
// text opens a section, and it is matched whole so that one heading can never reach into
// the next: a lazy match across "<h1></h1> … <h1>ДО 15.00</h1>" used to take every list
// between them for one section, or drop a section whose heading it could not read.
const HEADING = /<h1[^>]*>([\s\S]*?)<\/h1>/g;
// "ДО 15:00", "ДО 15.00", "ДО 15 Ч", "ДО 15 ЧАСОВА". Anything else ("ДО ЗАВРШЕТКА РАДОВА")
// still opens a section, one with no stated end.
const UNTIL = /^ДО\s+(\d{1,2})(?:[:.](\d{2}))?\s*(?:Ч(?:АСОВА|АСА)?\.?)?$/iu;

// What the bold label holds: the municipality, a colon, and -- when the closing tag is
// not where the colon is -- the start of the street list. BVK published
// "<strong>Земун: Бранка </strong>Пешића бб", which filed the outage under a municipality
// called "Земун: Бранка" and left the street as "Пешића бб", short of the name it began
// with. The colon is what separates the two, so the colon is what the split follows.
const LABEL = /^([^:]+?)\s*:\s*([\s\S]*)$/;

// A planned-works toggle can cover several municipalities ("у општинама Звездара и
// Земун"), each under a paragraph that holds nothing but its name in bold.
const BOLD_PARAGRAPH = /<p[^>]*>\s*<strong[^>]*>([^<]*)<\/strong>\s*<\/p>/g;
// "у општини Звездара, у петак …": one or two words, the registry says which.
const MUNICIPALITY_IN_TEXT = /општини\s+(\p{L}+)(?:\s+(\p{L}+))?/u;
// "у општинама Барајево и Лазаревац", "у општинама Савски венац, Врачар и Барајево".
const SEVERAL_MUNICIPALITIES = /општинама\s+([\p{L}\s,]+?)(?:\s*$|,\s*(?:у|од|најављ)\s|\s+(?:за|дана)\s|\.)/iu;
// A title names a municipality the registry may not know yet; it is still the label.
const MUNICIPALITY_IN_TITLE = /општини\s+([\p{Lu}\p{Ll}\s]+?)(?:\s*$|,)/u;
// "потрошачи у делу Улице …", "потрошачи у следећим улицама: …" and, without the "у",
// "потрошачи следећим улицама: …".
const AFFECTED = /без воде[^.]*?потрошачи\s+(?:у\s+)?(?:(?:следећим\s+)?улицама\s*:?\s*)?([\s\S]*?)\./;

// Belgrade's municipalities by their name in capitals, the way the section headings and
// titles write them, to the name the registry knows.
const MUNICIPALITIES = new Map(
  municipalitiesOf(BRANCH).map((name) => [name.toLocaleUpperCase('sr'), name])
);

export interface BvkFeed {
  outages: RawOutage[];
  // Dated toggles that carry a list and still yielded no row: the page changed under us.
  unreadable: string[];
}

function municipalityNamed(text: string): string | null {
  return MUNICIPALITIES.get(collapseWhitespace(text).toLocaleUpperCase('sr')) ?? null;
}

function municipalityIn(text: string): string | null {
  const words = text.match(MUNICIPALITY_IN_TEXT);

  if (!words) {
    return null;
  }

  return (words[2] ? municipalityNamed(`${words[1]} ${words[2]}`) : null) ?? municipalityNamed(words[1]);
}

function municipalitiesIn(title: string): string[] {
  const listed = title.match(SEVERAL_MUNICIPALITIES)?.[1] ?? '';

  return listed
    .split(/,|\sи\s/)
    .map(municipalityNamed)
    .filter((name): name is string => name !== null);
}

function readable(html: string): string {
  return collapseWhitespace(decodeEntities(stripTags(html)));
}

function splitStreets(value: string): string[] {
  return value
    .split(',')
    .map((street) => street.trim())
    .filter((street) => street.length > 1);
}

function toggles(html: string): Array<{ title: string; content: string }> {
  TOGGLE.lastIndex = 0;
  const found: Array<{ title: string; content: string }> = [];
  let match: RegExpExecArray | null;

  while ((match = TOGGLE.exec(html)) !== null) {
    found.push({ title: decodeEntities(match[1]), content: match[2] });
  }

  return found;
}

const FAULTS_PAGE = /Кварови\s+на\s+мрежи/i;
const PLANNED_PAGE = /Планирани\s+радови/i;

// A maintenance notice or a new layout answers with 200 and no toggles, which used to read
// as a day without water works. The page has to be the one this parser knows; and the fault
// list, in a city this size, is dated and filled every day.
function unrecognised(html: string, page: RegExp, dated: boolean): string[] {
  return page.test(html) && dated ? [] : ['not the page this parser reads'];
}

function untilOf(heading: string): TimeWindow | null {
  const until = heading.match(UNTIL);
  const end = until && clock(until[1], until[2]);
  return end ? { start: null, end } : null;
}

interface Section {
  heading: string;
  html: string;
}

// The content between one heading with text and the next. Whatever stands before the first
// such heading is a section too, with no heading, so a list above it is not lost.
function faultSections(content: string): Section[] {
  HEADING.lastIndex = 0;
  const headings = [...content.matchAll(HEADING)]
    .map((match) => ({ match, text: readable(match[1]) }))
    .filter(({ text }) => text.length > 0);

  const firstStart = headings[0]?.match.index ?? content.length;
  const sections: Section[] = [{ heading: '', html: content.slice(0, firstStart) }];

  for (const [index, { match, text }] of headings.entries()) {
    const start = (match.index ?? 0) + match[0].length;
    const end = headings[index + 1]?.match.index ?? content.length;
    sections.push({ heading: text, html: content.slice(start, end) });
  }

  return sections;
}

function unreadableToggle(title: string, content: string, rows: number): string | null {
  if (rows > 0 || !ANY_LIST_ITEM.test(content)) {
    return null;
  }

  return `toggle "${collapseWhitespace(title)}" yielded no rows`;
}

export function parseBvkFaults(html: string, sourceUrl: string): BvkFeed {
  const outages: RawOutage[] = [];
  const found = toggles(html);
  const dated = found.some(({ title }) => isoDateIn(title) !== null);
  const unreadable = unrecognised(html, FAULTS_PAGE, dated);

  for (const { title, content } of found) {
    const date = isoDateIn(title);

    if (!date) {
      continue;
    }

    const before = outages.length;

    for (const section of faultSections(content)) {
      const time = untilOf(section.heading);

      LIST_ITEM.lastIndex = 0;

      for (const item of section.html.matchAll(LIST_ITEM)) {
        const label = readable(item[1]);
        const labelled = label.match(LABEL);
        const municipality = labelled?.[1] ?? label;

        // Whatever the label held past the colon is street text the markup misplaced, and
        // it belongs at the head of the list rather than on the end of the city's name.
        const stray = labelled?.[2] ?? '';

        outages.push({
          utility: Utility.Water,
          kind: OutageKind.Emergency,
          date,
          cityNameCyrillic: municipality,
          branchCyrillic: BRANCH,
          areaLabel: municipality,
          time,
          streets: splitStreets([stray, readable(item[2])].filter(Boolean).join(' ')),
          reason: null,
          note: collapseWhitespace(decodeEntities(stripTags(item[0]))) || null,
          sourceUrl
        });
      }
    }

    const problem = unreadableToggle(title, content, outages.length - before);

    if (problem) {
      unreadable.push(problem);
    }
  }

  return { outages, unreadable };
}

interface MunicipalitySection {
  municipality: string | null;
  html: string;
}

// One section per bold municipality heading. A toggle without such headings is one
// section, for the municipality its title or its text names.
function plannedSections(title: string, content: string): MunicipalitySection[] {
  BOLD_PARAGRAPH.lastIndex = 0;
  const headings = [...content.matchAll(BOLD_PARAGRAPH)]
    .map((match) => ({ match, municipality: municipalityNamed(readable(match[1])) }))
    .filter(
      (heading): heading is { match: RegExpExecArray; municipality: string } =>
        heading.municipality !== null
    );

  if (headings.length === 0) {
    const several = municipalitiesIn(title);

    // One text for all of them, and nothing says which street is whose, so each gets the
    // whole notice. Read as one, Lazarevac's half of a shared notice reached nobody.
    if (several.length > 1) {
      return several.map((municipality) => ({ municipality, html: content }));
    }

    const municipality =
      municipalityIn(title) ??
      municipalityIn(readable(content)) ??
      title.match(MUNICIPALITY_IN_TITLE)?.[1]?.trim() ??
      null;
    return [{ municipality, html: content }];
  }

  return headings.map(({ match, municipality }, index) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = headings[index + 1]?.match.index ?? content.length;
    return { municipality, html: content.slice(start, end) };
  });
}

function plannedOutage(
  municipality: string,
  html: string,
  date: string,
  sourceUrl: string
): RawOutage {
  const text = readable(html);
  const affected = text.match(AFFECTED)?.[1] ?? '';

  return {
    utility: Utility.Water,
    kind: OutageKind.Planned,
    date,
    cityNameCyrillic: municipality,
    branchCyrillic: BRANCH,
    areaLabel: municipality,
    time: timeWindowIn(text),
    streets: affected
      ? affected
          .split(/,|\sи\s/)
          .map((street) => collapseWhitespace(street.replace(/\s+/g, ' ')))
          .filter((street) => street.length > 2 && street !== 'као')
      : [],
    reason: null,
    note: text || null,
    sourceUrl
  };
}

export function parseBvkPlannedWorks(html: string, sourceUrl: string): BvkFeed {
  const outages: RawOutage[] = [];
  const found = toggles(html);
  const unreadable = unrecognised(html, PLANNED_PAGE, true);

  for (const { title, content } of found) {
    const date = isoDateIn(title);

    if (!date || POSTPONED.test(title)) {
      continue;
    }

    const rows = plannedSections(title, content).flatMap(({ municipality, html: section }) =>
      municipality ? [plannedOutage(municipality, section, date, sourceUrl)] : []
    );

    outages.push(...rows);

    if (rows.length === 0 && !NO_WORKS.test(title)) {
      unreadable.push(`toggle "${collapseWhitespace(title)}" yielded no rows`);
    }
  }

  return { outages, unreadable };
}
