import type { RawOutage } from '../../src/lib/domain/outage';
import { MONTH_NAME, monthNamed } from './serbianMonths';

const DAY_MS = 24 * 60 * 60 * 1000;

// A notice for works that run longer than two weeks is a restriction regime rather than a
// list of days, and a row for every one of them would bury every other outage in the city.
// Such a notice gets its first fortnight; the full range stays in front of the reader in
// the note, which carries the announcement text.
const MAX_ANNOUNCED_DAYS = 14;

// Notices speak of the coming days. A yearless "N. месеца" further than this from the day
// of posting is a street or an anniversary that slipped past the phrase check below, and
// trusting it would show the outage on a day nobody announced.
const MAX_DAYS_FROM_POSTING = 10;

const POSTED_DAY = /^\d{4}-\d{2}-\d{2}/;
const ISO_DATE = /(\d{4})-(\d{2})-(\d{2})/;
const DOTTED_DATE = /(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/;
// Čačak writes the day first and gives the month and year only on the second date:
// "у периоду 15.-16.08.2026. године".
const DOTTED_DAY_RANGE = /(\d{1,2})\.\s*(?:[-–—]|до)\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/;
// Ruma: "Дана 24. и 25.11.2026. године".
const DOTTED_PAIR = /(\d{1,2})\.\s*и\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/i;
// "25.12. и 26.12.2026": without this the pair above was found from the first month on, and
// the notice read as the 12th and the 26th.
const DOTTED_TWO_DATES =
  /(\d{1,2})\.\s*(\d{1,2})\.\s*(?:(\d{4})\.?\s*)?и\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/i;
// "од 01.12. до 03.12.2026", with the year sometimes repeated on the first date.
const DOTTED_RANGE =
  /(\d{1,2})\.\s*(\d{1,2})\.\s*(?:(\d{4})\.?\s*)?(?:године\s*)?(?:[-–—]|до)\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/i;
const WEEKDAY = 'понедељак|уторак|среду|среда|четвртак|петак|суботу|субота|недељу|недеља';
// Sremska Mitrovica and Pančevo name the day in words: "у петак, 21. августа 2026. године".
// The year is required here, because "Булевар 23. октобра" is a street.
const WORDED_DATE = new RegExp(`(\\d{1,2})\\.?\\s*(${MONTH_NAME})\\s*(\\d{4})`, 'i');
// "у среду, 10. и четвртак, 11. јуна 2026" names two days; "10.–12. јуна 2026" a range.
const WORDED_SPAN = new RegExp(
  `(\\d{1,2})\\.\\s*(и|[-–—]|до)\\s*(?:(?:${WEEKDAY}),?\\s*)?(\\d{1,2})\\.?\\s*(${MONTH_NAME})\\s*(\\d{4})`,
  'i'
);
// Naissus writes "29. августа" with no year at all.
const DAY_AND_MONTH = new RegExp(`(\\d{1,2})\\.?\\s*(${MONTH_NAME})`, 'i');
// Many street names are a day and a month: "25. Маја", "8. марта", "Булевар 12. фебруара".
// A yearless date is read as the day of the works only where it reads as one: right after
// "у", "дана" or "за", with or without a weekday between ("У суботу 5. септембра", "дана
// 12. јуна"). Requiring the preposition directly before the day is what keeps out "улици
// 22. ...", "Булевар 12. фебруара" and "– 25. Маја": a street word or a dash stands there
// instead. A number after the month is a house number ("25. Маја број 72", "8.марта 16")
// unless it is a four-digit year.
const ANNOUNCED_DAY_AND_MONTH = new RegExp(
  `(?<!\\p{L})(?:у|дана|за)\\s+(?:(?:${WEEKDAY})\\s*,?\\s*)?(\\d{1,2})\\.?\\s*(${MONTH_NAME})(?!\\p{L})` +
    `(?!\\s*(?:број|бр\\.)?\\s*\\d{1,3}(?!\\d))`,
  'iu'
);
// "од 25. до 27. децембра", "25. и 26. децембра": two days of one month and no year.
const YEARLESS_SPAN = new RegExp(
  `(?<![\\p{L}\\d])(\\d{1,2})\\.\\s*(и|[-–—]|до)\\s*(?:(?:${WEEKDAY}),?\\s*)?(\\d{1,2})\\.\\s*(${MONTH_NAME})(?!\\p{L})`,
  'iu'
);
const TODAY = /(?<!\p{L})данас(?!\p{L})/iu;
const TOMORROW = /(?<!\p{L})сутра(?!\p{L})/iu;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** The ISO date of a calendar day, or null for a day no calendar has ("32.13."). */
export function calendarDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return `${year}-${pad(month)}-${pad(day)}`;
}

/** "HH:MM", or null when the numbers are no time of day: a house number, a date. */
export function clock(hours: string, minutes: string | undefined): string | null {
  const hour = Number(hours);
  const minute = Number(minutes ?? '0');

  if (hour > 24 || minute > 59 || (hour === 24 && minute > 0)) {
    return null;
  }

  return `${pad(hour)}:${pad(minute)}`;
}

function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(isoDate) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Every day from the first to the last, a fortnight at most; null when they are no range. */
export function daysFrom(first: string | null, last: string | null): string[] | null {
  if (!first || !last || last < first) {
    return null;
  }

  const count = Math.round((Date.parse(last) - Date.parse(first)) / DAY_MS) + 1;

  return Array.from({ length: Math.min(count, MAX_ANNOUNCED_DAYS) }, (_, offset) =>
    addDays(first, offset)
  );
}

/** The first dd.mm.yyyy or yyyy-mm-dd date in the text. */
export function isoDateIn(text: string): string | null {
  const iso = text.match(ISO_DATE);
  const dotted = text.match(DOTTED_DATE);

  if (iso && (!dotted || (iso.index ?? 0) <= (dotted.index ?? 0))) {
    return calendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }

  return dotted ? calendarDate(Number(dotted[3]), Number(dotted[2]), Number(dotted[1])) : null;
}

/**
 * "29. августа" in the year that puts it nearest to the day it was posted. A post from
 * 30 December about "3. јануара" means the coming January, and one from 3 January about
 * "30. децембра" the December just gone; notices speak of days within weeks of posting.
 */
export function dateFromPhrase(phrase: string, postedAt: string): string | null {
  const match = phrase.match(DAY_AND_MONTH);
  const month = match ? monthNamed(match[2]) : null;

  if (!match || month === null) {
    return null;
  }

  const posted = Date.parse(postedDay(postedAt));
  const year = Number(postedAt.slice(0, 4));
  const candidates = [year - 1, year, year + 1]
    .map((candidate) => calendarDate(candidate, month, Number(match[1])))
    .filter((date): date is string => date !== null);

  if (candidates.length === 0) {
    return null;
  }

  return candidates.reduce((nearest, date) =>
    Math.abs(Date.parse(date) - posted) < Math.abs(Date.parse(nearest) - posted) ? date : nearest
  );
}

/**
 * The day of the works when the text names it with no year: "у суботу 5. септембра". Only a
 * phrase that reads as a date counts (see ANNOUNCED_DAY_AND_MONTH), in the year nearest the
 * posting day, and only within MAX_DAYS_FROM_POSTING of it. A phrase further off is logged
 * and ignored, so the caller falls back to the posting day and flags it as not stated.
 */
function announcedDay(text: string, postedAt: string): string | null {
  const phrase = text.match(ANNOUNCED_DAY_AND_MONTH)?.[0];
  const date = phrase ? dateFromPhrase(phrase, postedAt) : null;

  if (!phrase || !date) {
    return null;
  }

  const distance = daysApart(date, postedDay(postedAt));

  if (distance > MAX_DAYS_FROM_POSTING) {
    console.warn(
      `Ignoring "${phrase}": ${date} is ${Math.round(distance)} days from posting on ` +
        `${postedDay(postedAt)}; using the posting day`
    );
    return null;
  }

  return date;
}

/** The days a text names without a year: one, a pair, or every day of a span. */
export function announcedYearlessDays(text: string, postedAt: string): string[] | null {
  const span = text.match(YEARLESS_SPAN);

  if (span) {
    const [, firstDay, joint, lastDay, month] = span;
    const first = dateFromPhrase(`${firstDay}. ${month}`, postedAt);
    const last = dateFromPhrase(`${lastDay}. ${month}`, postedAt);
    const near = last !== null && daysApart(last, postedDay(postedAt)) <= MAX_ANNOUNCED_DAYS;

    if (first && last && first < last && near) {
      return joint.toLowerCase() === 'и' ? [first, last] : daysFrom(first, last);
    }
  }

  const day = announcedDay(text, postedAt);

  return day ? [day] : null;
}

function daysApart(left: string, right: string): number {
  return Math.abs(Date.parse(left) - Date.parse(right)) / DAY_MS;
}

interface DateReading {
  pattern: RegExp;
  days: (match: RegExpMatchArray) => string[] | null;
}

function single(date: string | null): string[] | null {
  return date ? [date] : null;
}

const READINGS: DateReading[] = [
  {
    pattern: DOTTED_RANGE,
    days: (match) => {
      const [, firstDay, firstMonth, firstYear, lastDay, lastMonth, lastYear] = match.map(Number);
      // A range written without the first year that crosses New Year: "од 29.12. до 02.01.2027".
      const startYear = match[3] ? firstYear : firstMonth > lastMonth ? lastYear - 1 : lastYear;
      return daysFrom(
        calendarDate(startYear, firstMonth, firstDay),
        calendarDate(lastYear, lastMonth, lastDay)
      );
    }
  },
  {
    pattern: DOTTED_DAY_RANGE,
    days: (match) => {
      const [, firstDay, lastDay, month, year] = match.map(Number);
      return daysFrom(calendarDate(year, month, firstDay), calendarDate(year, month, lastDay));
    }
  },
  {
    pattern: DOTTED_TWO_DATES,
    days: (match) => {
      const [, firstDay, firstMonth, firstYear, lastDay, lastMonth, lastYear] = match.map(Number);
      const startYear = match[3] ? firstYear : firstMonth > lastMonth ? lastYear - 1 : lastYear;
      const first = calendarDate(startYear, firstMonth, firstDay);
      const second = calendarDate(lastYear, lastMonth, lastDay);
      return first && second && first < second ? [first, second] : null;
    }
  },
  {
    pattern: DOTTED_PAIR,
    days: (match) => {
      const [, firstDay, secondDay, month, year] = match.map(Number);
      const first = calendarDate(year, month, firstDay);
      const second = calendarDate(year, month, secondDay);
      return first && second && first < second ? [first, second] : null;
    }
  },
  {
    pattern: DOTTED_DATE,
    days: (match) => single(calendarDate(Number(match[3]), Number(match[2]), Number(match[1])))
  },
  {
    pattern: ISO_DATE,
    days: (match) => single(calendarDate(Number(match[1]), Number(match[2]), Number(match[3])))
  },
  {
    pattern: WORDED_SPAN,
    days: (match) => {
      const month = monthNamed(match[4]);
      const year = Number(match[5]);

      if (month === null) {
        return null;
      }

      const first = calendarDate(year, month, Number(match[1]));
      const last = calendarDate(year, month, Number(match[3]));

      if (match[2].toLowerCase() !== 'и') {
        return daysFrom(first, last);
      }

      return first && last && first < last ? [first, last] : null;
    }
  },
  {
    pattern: WORDED_DATE,
    days: (match) => {
      const month = monthNamed(match[2]);
      return month === null ? null : single(calendarDate(Number(match[3]), month, Number(match[1])));
    }
  }
];

/**
 * Every day the text names for the works, read from whichever date comes first in it. A
 * range or a pair of days at that place counts in full; a date no calendar has counts as
 * none.
 */
export function statedDaysIn(text: string): string[] | null {
  let earliest: { index: number; length: number; days: string[] } | null = null;

  for (const { pattern, days } of READINGS) {
    const match = text.match(pattern);
    const read = match ? days(match) : null;

    if (!match || !read) {
      continue;
    }

    const index = match.index ?? 0;
    const wider = earliest && index === earliest.index && match[0].length > earliest.length;

    if (!earliest || index < earliest.index || wider) {
      earliest = { index, length: match[0].length, days: read };
    }
  }

  return earliest?.days ?? null;
}

export interface AnnouncedDays {
  dates: string[];
  dateNotStated?: true;
}

function postedDay(postedAt: string): string {
  const day = postedAt.match(POSTED_DAY)?.[0];

  // Every feed we read dates its posts. One that stops doing so has changed shape, and a
  // row with an empty date is filtered out downstream without a word.
  if (!day) {
    throw new Error(`Post has no publication date to fall back on: "${postedAt}"`);
  }

  return day;
}

/**
 * The day a notice was posted, when it names no day of its own. "Данас" and "сутра" are
 * read against that day, but only when the passage uses one of the two: a notice that
 * says both is describing more than one day, and nothing tells which one is the outage.
 */
export function postingDay(postedAt: string, passage: string): AnnouncedDays {
  const posted = postedDay(postedAt);
  const today = TODAY.test(passage);
  const tomorrow = TOMORROW.test(passage);

  if (today !== tomorrow) {
    return { dates: [tomorrow ? addDays(posted, 1) : posted] };
  }

  return { dates: [posted], dateNotStated: true };
}

/**
 * The days a notice announces, from the first passage that names any, most specific
 * passage first. "Данас" and "сутра" are read from `about` alone, which has to be the part
 * that speaks of the water: the same post often says "данас" about something else entirely
 * (Gornji Milanovac's daily report mentions refuse collection "данас" beside it).
 */
export function announcedDays(
  passages: string[],
  postedAt: string,
  about = passages[0] ?? ''
): AnnouncedDays {
  for (const passage of passages) {
    const stated = statedDaysIn(passage);

    if (stated) {
      return { dates: stated };
    }

    // A passage with no dated day may still name one without a year ("у петак, 12. јуна").
    const yearless = announcedYearlessDays(passage, postedAt);

    if (yearless) {
      return { dates: yearless };
    }
  }

  return postingDay(postedAt, about);
}

export function onEachDay(
  days: AnnouncedDays,
  outage: Omit<RawOutage, 'date' | 'dateNotStated'>
): RawOutage[] {
  return days.dates.map((date) =>
    days.dateNotStated ? { ...outage, date, dateNotStated: true } : { ...outage, date }
  );
}
