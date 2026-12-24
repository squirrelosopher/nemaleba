import type { DailyTotals } from '../../src/lib/domain/city';
import type { RawOutage } from '../../src/lib/domain/outage';
import { Utility } from '../../src/lib/domain/utility';

const RETAINED_DAYS = 30;

export function totalsOn(outages: RawOutage[], date: string): DailyTotals {
  const sameDay = outages.filter((outage) => outage.date === date);

  return {
    date,
    electricityOutages: sameDay.filter((outage) => outage.utility === Utility.Electricity).length,
    waterOutages: sameDay.filter((outage) => outage.utility === Utility.Water).length
  };
}

/**
 * The recorded days, raised to what the announcements still standing say about them.
 *
 * A day used to be settled the moment it ended, and what was read about it later never
 * counted. When Kruševac was added its page listed sixteen outages of the past week above a
 * chart that said there had been none. Only upwards: most utilities take a notice down once
 * the water is back, so finding fewer now says nothing about that day. A day nobody recorded
 * stays off the chart, because the other utility was not counted on it either.
 */
export function raisedByLateNews(recorded: DailyTotals[], outages: RawOutage[]): DailyTotals[] {
  return recorded.map((day) => {
    const now = totalsOn(outages, day.date);

    return {
      date: day.date,
      electricityOutages: Math.max(day.electricityOutages, now.electricityOutages),
      waterOutages: Math.max(day.waterOutages, now.waterOutages)
    };
  });
}

// Each run rewrites today, so the last one decides it. A source that could not be read in
// that run contributes nothing, and an unreadable last run used to record a day of Niš's
// outages as none. Where data is missing, today can only be corrected upwards.
export function mergeHistory(
  previous: DailyTotals[],
  today: DailyTotals,
  missing: ReadonlySet<Utility> = new Set()
): DailyTotals[] {
  const byDate = new Map(previous.map((entry) => [entry.date, entry]));
  const earlier = byDate.get(today.date);

  const settled = (utility: Utility, now: number, before: number | undefined) =>
    missing.has(utility) ? Math.max(now, before ?? 0) : now;

  byDate.set(today.date, {
    date: today.date,
    electricityOutages: settled(
      Utility.Electricity,
      today.electricityOutages,
      earlier?.electricityOutages
    ),
    waterOutages: settled(Utility.Water, today.waterOutages, earlier?.waterOutages)
  });

  return [...byDate.values()]
    .sort((left, right) => left.date.localeCompare(right.date))
    .slice(-RETAINED_DAYS);
}
