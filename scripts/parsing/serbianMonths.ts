const GENITIVE_MONTHS = [
  'јануара', 'фебруара', 'марта', 'априла', 'маја', 'јуна',
  'јула', 'августа', 'септембра', 'октобра', 'новембра', 'децембра'
];

// Čačak titles its daily notice "Радови на мрежи 24 децембар 2026" and Zrenjanin writes "За
// четвртак 17. децембар". Read in the genitive alone, Čačak's fell back to the day the
// post was first published, in June, and not one of its outages ever reached the site.
const NOMINATIVE_MONTHS = [
  'јануар', 'фебруар', 'март', 'април', 'мај', 'јун',
  'јул', 'август', 'септембар', 'октобар', 'новембар', 'децембар'
];

// Genitives first: "март" would otherwise match the front of "марта" and leave its end.
export const MONTH_NAME = [...GENITIVE_MONTHS, ...NOMINATIVE_MONTHS].join('|');

export function monthNamed(name: string): number | null {
  const wanted = name.toLowerCase();
  const index = [GENITIVE_MONTHS, NOMINATIVE_MONTHS]
    .map((months) => months.indexOf(wanted))
    .find((found) => found !== -1);

  return index === undefined ? null : index + 1;
}
