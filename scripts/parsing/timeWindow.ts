import type { TimeWindow } from '../../src/lib/domain/outage';
import { clock } from './dates';

// One reading of "when" for every source. There used to be six, each with its own list of
// hour words, and each missed what another knew: "од 8 до 22 сата" had no window on
// Belgrade's planned works because that parser wanted minutes on both ends. "х" is the "h" of
// a notice written in Latin script, once the text has been put into Cyrillic.
const HOUR_WORD = '(?:часова|часа|часу|час|сати|сата|сат|ч|h|х)(?!\\p{L})';
const CLOCK = '(\\d{1,2})(?:[:.](\\d{2}))?';

// "од 8 до 15 часова", "од 08.30 до 18 сати", "10-11 часова", "између 9 и 12 часова". The
// opening "од" is optional only because an hour word has to follow: "од 12 до 30" is as
// likely a run of house numbers, so a range with neither minutes nor an hour word is none.
const RANGE = new RegExp(
  `(?:(?:од|између)\\s*)?(?<!\\d)${CLOCK}\\s*(?:${HOUR_WORD}\\s*)?(?:до|и|-|–|—)\\s*${CLOCK}(\\s*${HOUR_WORD})?`,
  'giu'
);
const UNTIL = new RegExp(`(?<!\\p{L})до\\s+${CLOCK}\\s*${HOUR_WORD}`, 'iu');
const FROM = new RegExp(`(?<!\\p{L})од\\s+${CLOCK}\\s*${HOUR_WORD}`, 'iu');
// Pančevo gives the moment the water went: "данас у 16.30 часова", "у 12 и 45 часова".
const AT = new RegExp(`(?<!\\p{L})у\\s+(\\d{1,2})(?:(?:[:.]|\\s+и\\s+)(\\d{2}))?\\s*${HOUR_WORD}`, 'iu');

// Sremska Mitrovica: "у времену од 8,30 до 13,30 сати". A comma between two numbers is a
// time only next to a word that makes it one; elsewhere it separates house numbers.
const COMMA_CLOCK = /(\d{1,2}),(\d{2})(?=\s*(?:до\s+\d{1,2},\d{2}\s*)?(?:часова|часа|сати|сата|h|х))/giu;

// "у трајању од 4 сата", "у року од 24 часа", "могу трајати до 4 сата": how long, not when.
const DURATION = new RegExp(
  `(?:трајању|року)\\s+(?:од|до)\\s+\\d{1,2}(?:\\s*(?:до|-|–)\\s*\\d{1,2})?\\s*${HOUR_WORD}` +
    `|трај\\p{L}*\\s+(?:до|око|и\\s+до|најмање|максимално)\\s+[1-5]\\s*${HOUR_WORD}` +
    `|наредн\\p{L}*\\s+\\d{1,2}\\s*${HOUR_WORD}`,
  'giu'
);
// "од 15.12 до 17.12.2026": dates, and read as a quarter past three they hid the hours that
// followed them.
const DATE_RANGE = /\d{1,2}\.\s*\d{1,2}\.?\s*(?:до|-|–|—|и)\s*\d{1,2}\.\s*\d{1,2}\.\s*\d{4}/giu;

function opensWith(text: string, word: string): boolean {
  return text.toLowerCase().startsWith(word);
}

// "од 01.12 до 03.12" with no hour word: every number after a full stop is a month.
function couldBeDates(range: string): boolean {
  const afterStops = [...range.matchAll(/\d{1,2}\.(\d{2})/g)].map(([, number]) => Number(number));

  return afterStops.length === 2 && afterStops.every((number) => number >= 1 && number <= 12);
}

/**
 * The first window the text states. A range whose numbers no clock shows ("од 10.75 до
 * 12 часова") makes the whole text unreadable: its second half is not a closing time to
 * fall back on.
 */
export function timeWindowIn(passage: string): TimeWindow | null {
  const text = passage
    .replace(DATE_RANGE, ' ')
    .replace(DURATION, ' ')
    .replace(COMMA_CLOCK, '$1.$2');

  for (const match of text.matchAll(RANGE)) {
    const [whole, fromHour, fromMinute, toHour, toMinute, hourWord] = match;
    const between = opensWith(whole, 'између');
    const joinedByAnd = /\sи\s/iu.test(whole);

    // "и" joins a range only after "између"; anywhere else it joins two streets or dates.
    if (joinedByAnd !== between) {
      continue;
    }

    const led = opensWith(whole, 'од') || between;
    const hasMinutes = fromMinute !== undefined || toMinute !== undefined;

    if (hourWord === undefined && !(led && hasMinutes && !couldBeDates(whole))) {
      continue;
    }

    const start = clock(fromHour, fromMinute);
    const end = clock(toHour, toMinute);

    return start && end ? { start, end } : null;
  }

  const until = text.match(UNTIL);
  const untilClock = until && clock(until[1], until[2]);

  if (untilClock) {
    return { start: null, end: untilClock };
  }

  const from = text.match(FROM) ?? text.match(AT);
  const fromClock = from && clock(from[1], from[2]);

  return fromClock ? { start: fromClock, end: null } : null;
}
