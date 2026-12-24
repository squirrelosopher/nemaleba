import { MONTH_NAME } from './serbianMonths';

// What follows a number and its full stop when the two are a street's name: "Булевар 12.
// фебруара", "29. новембра", "23. пролетерске".
const NUMBERED_TAIL = `(?:${MONTH_NAME}|бригад|дивизиј|пролетерск|црногорск|личк|крајишк|српск)`;
const NUMBERED_NAME = new RegExp(`(\\d{1,2})\\.(?=\\s*${NUMBERED_TAIL})`, 'giu');
const HELD_STOP = '\u2024';

// A full stop ends a sentence unless an abbreviation stands before it: Novi Sad's "Улица
// Петефи Шандора (бр. 172 – 194) и околне улице" was cut after "(бр" and shown that way.
// After a digit it ends one only when a capital follows ("код броја 7. Постоји ..."),
// since "25. децембра" and "2026. године" go on in lower case.
const ABBREVIATION = '(?<!\\p{L})(?:[Бб]р|[Уу]л|[Дд]р|[Пп]роф|[Бб]ул|[Пп]л|[Сс]в|[Тт]зв|[Нн]пр|[Тт]ј)';
const SENTENCE_BREAK = new RegExp(`(?<!\\d|${ABBREVIATION})\\.\\s+|(?<=\\d)\\.\\s+(?=\\p{Lu})`, 'u');

function hold(text: string): string {
  return text.replace(NUMBERED_NAME, `$1${HELD_STOP}`);
}

function release(text: string): string {
  return text.replaceAll(HELD_STOP, '.');
}

export function sentencesOf(text: string): string[] {
  return hold(text)
    .split(SENTENCE_BREAK)
    .map((sentence) => release(sentence).trim())
    .filter(Boolean);
}

// "Др. П. Стојановића" in a street list; in running text a single capital before a stop is as
// often the end of a sentence ("Блок Б. Истовремено ..."), so only lists are read this way.
const INITIAL = /(?<!\p{L})([Дд]р|[Пп]роф|[Сс]в|[Бб]р|\p{Lu})\.(?=\s*(?:\p{Lu}|\d))/gu;

/**
 * Hides the stops inside numbered street names while `list` looks for where a list ends. A
 * pattern that ends a street at the first full stop left "Булевар 12" of "Булевар 12.
 * фебруара", and "22" of "22. децембра".
 */
export function streetsWithNumbers(text: string, list: (held: string) => string[]): string[] {
  return list(hold(text).replace(INITIAL, `$1${HELD_STOP}`)).map(release);
}
