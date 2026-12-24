import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { collapseWhitespace, decodeEntities, stripTags } from './html';
import { announcedDays, onEachDay } from './dates';
import { deniesInterruption } from './interruption';
import { sentencesOf, streetsWithNumbers } from './sentences';
import { timeWindowIn } from './timeWindow';
import { splitStreetList } from './waterInterruption';

// Čačak announces in two shapes. Planned works are an image under a title that says it all:
//   Извођење радова на раскрсници улица Немањине и Кнеза Милоша
//   у периоду 15.-16.08.2026. године
// Faults are one post rewritten every day, dated in the title and written out in the body:
//   Радови на мрежи 24 децембар 2026
//   Квар на водоводној мрежи у улици Владана Шићевића, и на Старчевића путу. ...
const CITY = 'Чачак';
const ABOUT_WATER = /радов|квар|хавариј|прекид|вод[аеоу]|водоснабдевањ|рестрикциј/i;
const NOT_AN_OUTAGE = /цен[аеи]|ценовник|тендер|набавк|конкурс|запошљавањ|извештај|одлук|анкет/i;
const STREETS = /(?:улиц[аеи]|ул\.)\s+(.+?)(?=\s+у\s+периоду|\s+у\s+Чачку|\s+од\s+\d|$)/iu;
const EMERGENCY = /квар|хавариј|оштећењ|пуцањ/i;
// The body lists sewer works beside water ones, and only the water ones cut anybody off.
const WATER_FAULT = /(?:квар|хавариј|радов|прекид)\S*\s+(?:на\s+)?водовод|без\s+воде/i;
const NONE = /(?<!\p{L})(?:нема|није\s+било)(?!\p{L})/iu;
const MAX_NOTE_LENGTH = 500;

function plain(html: string): string {
  return collapseWhitespace(decodeEntities(stripTags(html)).replace(/\s+/g, ' '));
}

function streetsIn(text: string): string[] {
  return streetsWithNumbers(text, (held) => splitStreetList(held.match(STREETS)?.[1] ?? ''));
}

export function parseCacakNotice(
  title: string,
  content: string,
  postedAt: string,
  sourceUrl: string
): RawOutage[] {
  const heading = plain(title);

  if (!ABOUT_WATER.test(heading) || NOT_AN_OUTAGE.test(heading)) {
    return [];
  }

  const text = plain(content);
  const faults = sentencesOf(text).filter(
    (sentence) => WATER_FAULT.test(sentence) && !deniesInterruption(sentence) && !NONE.test(sentence)
  );
  const body = faults.join('. ');

  // The daily post is there on a quiet day too, and on one with nothing but sewer works.
  if (text && faults.length === 0 && !STREETS.test(heading)) {
    return [];
  }

  return onEachDay(announcedDays([heading, body], postedAt, `${heading} ${body}`), {
    utility: Utility.Water,
    kind: EMERGENCY.test(`${heading} ${body}`) ? OutageKind.Emergency : OutageKind.Planned,
    cityNameCyrillic: CITY,
    branchCyrillic: CITY,
    areaLabel: CITY,
    time: timeWindowIn(body || heading),
    streets: faults.length > 0 ? faults.flatMap(streetsIn) : streetsIn(heading),
    reason: null,
    note: (body || heading).slice(0, MAX_NOTE_LENGTH),
    sourceUrl
  });
}
