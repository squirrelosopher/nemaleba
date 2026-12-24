import type { City, Registry, SourceGap } from '../../src/lib/domain/city';
import { coversCity, type Provider } from '../../src/lib/domain/provider';

export interface UnreadSource {
  provider: Provider;
  branches: string[] | null;
  lastReadAt: string | null;
}

// A feed names the branches it carries, and by name the few municipalities it carries from
// a branch that is otherwise another feed's.
function isBehind(branches: string[] | null, city: City): boolean {
  return (
    branches === null ||
    branches.includes(city.branchCyrillic) ||
    branches.includes(city.nameCyrillic)
  );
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
      if (!coversCity(provider, city.id) || !isBehind(branches, city)) {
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
