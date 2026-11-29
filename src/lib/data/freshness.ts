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
