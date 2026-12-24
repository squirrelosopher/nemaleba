import type { CityDataset, Registry } from '$lib/domain/city';

type Fetcher = typeof fetch;

const HTTP_NOT_FOUND = 404;

// Named by every load that reads collected data, so a tab that stays open can ask for all
// of it again without reloading the page. The registry says which sources could be read and
// a city's file holds what they said; refreshed apart, a warning could disappear while the
// incomplete schedule it was about stayed on screen.
export const OUTAGE_DATA = 'app:outage-data';

// How old the registry in an open tab may get before the next navigation reads it again.
// Pages are published every few hours and served with a ten-minute cache, so checking
// more often only rereads what the browser already holds.
export const REGISTRY_REFRESH_MS = 10 * 60 * 1000;

export async function loadRegistry(fetcher: Fetcher, base: string): Promise<Registry> {
  const response = await fetcher(`${base}/data/registry.json`);

  if (!response.ok) {
    throw new Error(`registry unavailable (${response.status})`);
  }

  return (await response.json()) as Registry;
}

export async function loadCityDataset(
  fetcher: Fetcher,
  base: string,
  cityId: string
): Promise<CityDataset | null> {
  const response = await fetcher(datasetPath(base, cityId));

  if (response.status === HTTP_NOT_FOUND) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`city dataset unavailable (${response.status}) for ${cityId}`);
  }

  return (await response.json()) as CityDataset;
}

/**
 * Whether a city's schedule can be had right now. Asked before an open tab reads everything
 * again: on a phone between masts the page then stays as it was, with its own age on it,
 * rather than turning into an error or passing old rows off as just collected.
 */
export async function canReadCity(base: string, cityId: string): Promise<boolean> {
  try {
    return (await fetch(datasetPath(base, cityId))).ok;
  } catch {
    return false;
  }
}

function datasetPath(base: string, cityId: string): string {
  return `${base}/data/cities/${cityId}.json`;
}

// Straight from the network, past whatever the browser is holding. A notification is
// sent the moment the data is collected, while the page carrying it is published a
// minute later and then cached for ten, so a reader who taps at once can be looking at
// a page older than the outage they were told about.
export async function reloadCityDataset(
  base: string,
  cityId: string
): Promise<CityDataset | null> {
  try {
    const response = await fetch(datasetPath(base, cityId), { cache: 'reload' });

    return response.ok ? ((await response.json()) as CityDataset) : null;
  } catch {
    return null;
  }
}
