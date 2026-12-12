import type { Registry, SourceGap } from '$lib/domain/city';

export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export function isStaleAt(timestamp: string | null, now: number): boolean {
  if (timestamp === null) {
    return true;
  }

  const then = Date.parse(timestamp);
  return !Number.isFinite(then) || now - then > STALE_AFTER_MS;
}

export function staleGapsFor(registry: Registry, cityId: string, now: number): SourceGap[] {
  return (registry.unavailable ?? []).filter(
    (gap) => gap.cityIds.includes(cityId) && isStaleAt(gap.unavailableSince, now)
  );
}

// The gaps that have lasted past the threshold anywhere, one per source. A source split
// by region is recorded as several gaps, one per age; a page about the whole country
// names the source once and gives the oldest successful read, the one that matters.
export function staleSourcesAcross(gaps: SourceGap[], now: number): SourceGap[] {
  const bySource = new Map<string, SourceGap>();

  for (const gap of gaps) {
    if (!isStaleAt(gap.unavailableSince, now)) {
      continue;
    }

    const known = bySource.get(gap.providerId);
    bySource.set(gap.providerId, known ? oldestOf(known, gap) : gap);
  }

  return [...bySource.values()];
}

function oldestOf(left: SourceGap, right: SourceGap): SourceGap {
  const merged = { ...left, cityIds: [...left.cityIds, ...right.cityIds] };

  // An unknown last read is the oldest of all.
  if (left.lastReadAt === null || right.lastReadAt === null) {
    return { ...merged, lastReadAt: null };
  }

  return { ...merged, lastReadAt: left.lastReadAt < right.lastReadAt ? left.lastReadAt : right.lastReadAt };
}
