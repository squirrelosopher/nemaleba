import type { CityDataset, SourceGap } from '../../src/lib/domain/city';
import type { RawOutage } from '../../src/lib/domain/outage';
import { municipalitiesOf } from './cityRollup';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * What the last readable run knew about today and the days ahead, for the cities whose
 * source cannot be read now.
 *
 * Čačak and Gornji Milanovac answer GitHub's machines about two times in three. Without
 * this a fault announced at eight was on the page at eight, gone at nine and back at ten,
 * and works EPS had announced for tomorrow vanished whenever one regional page timed out.
 * Nothing past is carried, so yesterday's outage is never shown as today's, and nothing is
 * carried for longer than a day: by then the notice may have been withdrawn.
 *
 * `readNow` are the pages and posts that were read this time. What one of those says now is
 * the last word on it, even when another feed of the same source failed: carried beside it,
 * a fault extended from three o'clock to six stood on the page twice.
 */
export function carriedForward(
  datasets: CityDataset[],
  gaps: SourceGap[],
  readNow: ReadonlySet<string>,
  today: string,
  now: Date
): RawOutage[] {
  const recent = gaps.filter((gap) => now.getTime() - Date.parse(gap.unavailableSince) <= MAX_AGE_MS);
  const carried = new Map<string, RawOutage>();

  // Belgrade's page repeats the rows of its municipalities, and a row's id is made from the
  // name it was filed under. The narrower pages go first, so what is left on the wider one
  // is what was filed under the city itself.
  const narrowFirst = [...datasets].sort((left, right) => width(left) - width(right));

  for (const { city, outages } of narrowFirst) {
    const missing = new Set(
      recent.filter((gap) => gap.cityIds.includes(city.id)).map((gap) => gap.utility)
    );

    for (const { id, ...outage } of outages) {
      const stillKnown = missing.has(outage.utility) && !readNow.has(outage.sourceUrl);

      if (stillKnown && outage.date >= today && !carried.has(id)) {
        carried.set(id, {
          ...outage,
          cityNameCyrillic: city.nameCyrillic,
          branchCyrillic: city.branchCyrillic
        });
      }
    }
  }

  return [...carried.values()];
}

function width(dataset: CityDataset): number {
  return municipalitiesOf(dataset.city.nameCyrillic).length;
}
