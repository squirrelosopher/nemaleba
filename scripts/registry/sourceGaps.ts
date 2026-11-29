import type { City, Registry, SourceGap } from '../../src/lib/domain/city';
import { coversCity, type Provider } from '../../src/lib/domain/provider';

export interface UnreadSource {
  provider: Provider;
  branches: string[] | null;
  lastReadAt: string | null;
}

export function gapsFor(
  unread: UnreadSource[],
  cities: City[],
  generatedAt: string,
  previous?: Registry
): SourceGap[] {
  return unread.flatMap(({ provider, branches, lastReadAt }) => {
    const prior = new Map(
      (previous?.unavailable ?? [])
        .filter((gap) => gap.providerId === provider.id)
        .flatMap((gap) => gap.cityIds.map((id) => [id, gap] as const))
    );
    const groups = new Map<string, SourceGap>();

    for (const city of cities) {
      if (!coversCity(provider, city.id) || (branches !== null && !branches.includes(city.branchCyrillic))) {
        continue;
      }

      // A newly failed region must not inherit the age of a different region's gap.
      const before = prior.get(city.id);
      const since = before?.unavailableSince ?? generatedAt;
      const lastRead = before
        ? before.lastReadAt
        : previous?.unavailable && previous.cities.some(({ id }) => id === city.id)
          ? previous.generatedAt
          : lastReadAt;
      const key = JSON.stringify([since, lastRead]);
      const gap = groups.get(key) ?? {
        providerId: provider.id,
        utility: provider.utility,
        cityIds: [],
        lastReadAt: lastRead,
        unavailableSince: since
      };
      gap.cityIds.push(city.id);
      groups.set(key, gap);
    }

    return [...groups.values()];
  });
}
