import {
  DAY_COUNT_INDEX,
  type AffectedCity,
  type City,
  type DailySummary,
  type SourceGap
} from '$lib/domain/city';
import type { Utility } from '$lib/domain/utility';

// The summary is fixed when the collector runs, and the first run of a day lands a few
// hours after midnight. In between, "today and the days ahead" still began yesterday.
// With per-date counts the date in Belgrade when the page is read decides what is ahead; a registry written
// before those counts existed is shown as it was built, since nothing better is known.
export function summaryOn(summary: DailySummary, today: string): DailySummary {
  if (today <= summary.date || summary.affected.some((city) => city.days === undefined)) {
    return summary;
  }

  const affected = summary.affected
    .map((city): AffectedCity => {
      const ahead = Object.entries(city.days ?? {}).filter(([date]) => date >= today);

      return {
        ...city,
        electricityOutages: sum(ahead.map(([, counts]) => counts[DAY_COUNT_INDEX.electricity])),
        waterOutages: sum(ahead.map(([, counts]) => counts[DAY_COUNT_INDEX.water])),
        days: Object.fromEntries(ahead)
      };
    })
    .filter((city) => city.electricityOutages + city.waterOutages > 0);

  return {
    date: today,
    electricityOutages: sum(affected.map((city) => city.electricityOutages)),
    waterOutages: sum(affected.map((city) => city.waterOutages)),
    affected
  };
}

export interface OverviewRow {
  id: string;
  nameCyrillic: string;
  electricityOutages: number;
  waterOutages: number;
  // Utilities whose source for this place could not be read on the last run. Its count
  // is whatever the readable sources said, which may well be nothing.
  unverified: Utility[];
}

// Every place with an outage ahead, and every place behind a feed that could not be
// read. Leaving the second kind out made an unreadable source look like a quiet town:
// the row simply was not there.
export function overviewRows(
  affected: AffectedCity[],
  gaps: SourceGap[],
  cities: City[]
): OverviewRow[] {
  const rows = new Map<string, OverviewRow>(
    affected.map((city) => [
      city.id,
      {
        id: city.id,
        nameCyrillic: city.nameCyrillic,
        electricityOutages: city.electricityOutages,
        waterOutages: city.waterOutages,
        unverified: []
      }
    ])
  );
  const cityById = new Map(cities.map((city) => [city.id, city]));

  for (const gap of gaps) {
    for (const cityId of gap.cityIds) {
      const city = cityById.get(cityId);

      // A gap can outlive the page it named; there is nothing to link a row to then.
      if (!city) {
        continue;
      }

      const row = rows.get(cityId) ?? {
        id: city.id,
        nameCyrillic: city.nameCyrillic,
        electricityOutages: 0,
        waterOutages: 0,
        unverified: []
      };

      if (!row.unverified.includes(gap.utility)) {
        row.unverified.push(gap.utility);
      }

      rows.set(cityId, row);
    }
  }

  return [...rows.values()];
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
