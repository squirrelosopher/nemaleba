// When the collector is meant to run, UTC, ten minutes past the hour. Shaped to when the
// utilities publish: hourly from 03 to 09, every second hour to 20, nothing overnight. The
// Worker's crons (worker/wrangler.toml) keep these same hours.
const SLOT_HOURS = [3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20];
const SLOT_MINUTE = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

function slotsOn(day: number): number[] {
  return SLOT_HOURS.map((hour) => day + (hour * 60 + SLOT_MINUTE) * 60_000);
}

/** How many collection slots have come and gone since the last collection. */
export function slotsSince(last: Date, now: Date): number {
  const from = last.getTime();
  const to = now.getTime();
  let passed = 0;

  for (let day = Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate()); day <= to; day += DAY_MS) {
    passed += slotsOn(day).filter((slot) => slot > from && slot <= to).length;
  }

  return passed;
}
