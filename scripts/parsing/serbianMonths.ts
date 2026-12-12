const GENITIVE_MONTHS = [
  'јануара', 'фебруара', 'марта', 'априла', 'маја', 'јуна',
  'јула', 'августа', 'септембра', 'октобра', 'новембра', 'децембра'
];

export const DAY_AND_MONTH = new RegExp(`(\\d{1,2})\\.?\\s*(${GENITIVE_MONTHS.join('|')})`, 'i');

export function monthFromGenitive(name: string): number | null {
  const index = GENITIVE_MONTHS.indexOf(name.toLowerCase());
  return index === -1 ? null : index + 1;
}

const MILLISECONDS_PER_DAY = 86_400_000;
const YEAR_CANDIDATES = [-1, 0, 1];

function isoOf(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// The phrase names a day and a month but no year, and the year the post was published is
// wrong at either end of December: "2. јануара" in a post from 30 December is next year,
// "31. децембра" in a post from 2 January is last year. The year that lands the date
// nearest the publication is the one meant, which every announcement here is.
function nearestYear(month: number, day: number, publishedIso: string): number {
  const published = Date.parse(`${publishedIso.slice(0, 10)}T00:00:00Z`);
  const year = Number(publishedIso.slice(0, 4));

  const distance = (candidate: number) =>
    Math.abs(Date.UTC(candidate, month - 1, day) - published) / MILLISECONDS_PER_DAY;

  return YEAR_CANDIDATES.map((offset) => year + offset).reduce((best, candidate) =>
    distance(candidate) < distance(best) ? candidate : best
  );
}

/** "29. августа", in the year that puts it nearest the date the post was published. */
export function dateFromPhrase(phrase: string, publishedIso: string): string | null {
  const match = phrase.match(DAY_AND_MONTH);

  if (!match) {
    return null;
  }

  const month = monthFromGenitive(match[2]);

  if (month === null) {
    return null;
  }

  const day = Number(match[1]);
  return isoOf(nearestYear(month, day, publishedIso), month, day);
}
