import type { TimeWindow } from '../../src/lib/domain/outage';

const CLOCK = /^(\d{1,2}):(\d{2})$/;
const LAST_HOUR = 24;
const LAST_MINUTE = 59;

// "8:00" sorted after "10:00" and "30:00" was printed as a time: a house-number range,
// "од 12 до 30", read as hours. One check on every source's output, so a parser that
// mistakes a number for a time costs the row its window rather than telling a reader the
// water is off until half past six the next morning.
function normaliseClock(value: string): string | null {
  const match = value.match(CLOCK);

  if (!match) {
    return null;
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);

  if (hours > LAST_HOUR || minutes > LAST_MINUTE || (hours === LAST_HOUR && minutes > 0)) {
    return null;
  }

  return `${String(hours).padStart(2, '0')}:${match[2]}`;
}

export function normaliseWindow(window: TimeWindow | null): TimeWindow | null {
  if (!window) {
    return null;
  }

  const start = window.start === null ? null : normaliseClock(window.start);
  const end = window.end === null ? null : normaliseClock(window.end);

  if ((window.start !== null && start === null) || (window.end !== null && end === null)) {
    return null;
  }

  if (start !== null) {
    return { start, end };
  }

  return end === null ? null : { start: null, end };
}
