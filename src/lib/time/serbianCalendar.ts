export function parseIsoDate(iso: string): Date {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function toIsoDate(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const TIME_ZONE = 'Europe/Belgrade';

// The calendar date in Serbia, wherever the reader is and whatever the prerendering
// machine's zone. Taken from the device's own clock, a reader abroad -- or anyone at
// 00:30 on a phone set to UTC -- saw yesterday's outages filed under "today".
export function todayInBelgrade(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((candidate) => candidate.type === type)?.value ?? '';

  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function dayOffsetFromToday(iso: string): number {
  const millisecondsPerDay = 86_400_000;
  const target = parseIsoDate(iso).getTime();
  const today = parseIsoDate(todayInBelgrade()).getTime();

  return Math.round((target - today) / millisecondsPerDay);
}
