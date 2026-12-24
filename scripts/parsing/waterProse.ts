import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { announcedDays, onEachDay } from './dates';
import { collapseWhitespace, decodeEntities, stripTags } from './html';
import { deniesInterruption, mentionsInterruption } from './interruption';
import { sentencesOf } from './sentences';
import { timeWindowIn } from './timeWindow';

const MAX_STREET_LENGTH = 95;

// The sentence that names who is cut off, in the two ways these utilities write it. Others
// in the same post ("Воде неће бити до завршетка радова") say it again without a place.
const NAMES_THE_AFFECTED =
  /без\s+воде|дошло\s+(?:је\s+)?до\s+прекида|прекид\s+(?:у\s+)?водоснабдевањ\p{L}*\s+је/iu;
// "... и у Улици Милоша Обилића, а недостатак воде и нижи притисак осетиће и станари".
const ANOTHER_CLAUSE = /,\s+(?:а|али|док|јер|па)\s.*$/iu;
const RESOLVED = /нормализовано|нормализован/i;

// The location follows the verb that says people are left without water.
// "дошло до прекида у водоснабдевању у Улици Јове Максина, на потезу од ..."
const AFTER_INTERRUPTION = /прекид\p{L}*\s+(?:у\s+)?водоснабдевањ\p{L}*\s+(?:је\s+)?(?:и\s+)?у\s+(.+)$/iu;
const AFTER_VERB = /(?:бити|остала|остало|остали|остати|остаје)\s+(.+)$/i;
const LEAD_NOUNS = /^(?:потрошачи|корисници|станари)\s*/i;
const STREET_LEAD = /^(?:у\s+)?(?:следећим\s+)?(?:улицама\s+у\s+граду|граду|улицама|улици|улице|улица|део\s+улице|делу\s+улице)\s*:?\s*/i;
const IN_AREA = /\s+у\s+(\p{Lu}[\p{L}\s]{2,})$/u;
// "без воде су потрошачи у следећим улицама: X и Y" carries no verb from the list above.
const STREET_LIST = /улицама\s*:\s*(.+)$/i;
// Fragments that are never a street name.
const NOT_A_STREET = /без\s+воде|водоснабдев|напајањ|електрич|потрошач|корисни/i;

// "Светог Саве, на потезу од Књићанинове до Јове Максина" is one street and the part of it
// that is cut off. Split at the comma, the stretch stood in the list as a street.
const STRETCH = /^(?:на\s+(?:потезу|делу)|од|између)\s/i;
const BETWEEN_TWO = /(?:^|,\s*)између\s(?!.*\sи\s)/i;
const CONNECTIVE = /^(?:као|и)\s+/i;

function splitStreets(text: string): string[] {
  const parts: string[] = [];

  for (const [, separator, piece] of text.matchAll(/(^|,|\sи\s)\s*((?:(?!,|\sи\s).)*)/giu)) {
    const part = piece.trim();
    const last = parts.at(-1);

    if (last !== undefined && separator.trim() === 'и' && BETWEEN_TWO.test(last)) {
      parts[parts.length - 1] = `${last} и ${part}`;
    } else if (last !== undefined && STRETCH.test(part)) {
      parts[parts.length - 1] = `${last}, ${part}`;
    } else if (!/^као$/i.test(part)) {
      parts.push(part);
    }
  }

  return parts
    .map((street) =>
      street.replace(CONNECTIVE, '').replace(STREET_LEAD, '').trim().replace(/[.,;]$/, '')
    )
    .filter(
      (street) =>
        street.length > 2 && street.length <= MAX_STREET_LENGTH && !NOT_A_STREET.test(street)
    );
}

export interface ProseOptions {
  city: string;
  /** Settlement names appear in the locative; map the ones worth showing as labels. */
  nominative?: Record<string, string>;
  kind?: OutageKind;
  /** A day the source read outside the body (Pančevo's title); it wins over the prose. */
  statedDate?: string;
}

export function parseWaterProse(
  content: string,
  postedAt: string,
  sourceUrl: string,
  options: ProseOptions
): RawOutage[] {
  const body = collapseWhitespace(decodeEntities(stripTags(content)));

  if (RESOLVED.test(body) && !mentionsInterruption(body)) {
    return [];
  }

  return sentencesOf(body)
    .filter((sentence) => NAMES_THE_AFFECTED.test(sentence) && !deniesInterruption(sentence))
    .flatMap((raw) => {
      const sentence = `${raw.replace(/\.$/, '')}.`;
      const tail = (
        sentence.match(STREET_LIST)?.[1] ??
        sentence.match(AFTER_VERB)?.[1] ??
        sentence.match(AFTER_INTERRUPTION)?.[1] ??
        ''
      )
        .replace(/\.$/, '')
        .trim();
      const located = tail.replace(LEAD_NOUNS, '').replace(ANOTHER_CLAUSE, '').trim();

      const inflected = located.match(IN_AREA)?.[1]?.trim();
      const area = inflected ? options.nominative?.[inflected] ?? inflected : undefined;
      const streets = located.replace(IN_AREA, '').trim();

      // The sentence that says who is left without water usually names the day too
      // ("у петак, 21. августа 2026. године, ... без воде"); the rest of the post is the
      // next place to look.
      const days = options.statedDate
        ? { dates: [options.statedDate] }
        : announcedDays([sentence, body], postedAt);

      return onEachDay(days, {
        utility: Utility.Water,
        kind: options.kind ?? OutageKind.Emergency,
        cityNameCyrillic: options.city,
        branchCyrillic: options.city,
        areaLabel: area && area.length <= MAX_STREET_LENGTH ? area : options.city,
        time: timeWindowIn(sentence),
        streets: splitStreets(streets),
        reason: null,
        note: sentence,
        sourceUrl
      });
    })
    .filter((outage) => outage.streets.length > 0 || outage.time !== null);
}
