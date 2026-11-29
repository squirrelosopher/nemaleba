import { describe, expect, it } from 'vitest';
import { Utility } from '$lib/domain/utility';
import type { Registry } from '$lib/domain/city';
import { isStaleAt, STALE_AFTER_MS, staleGapsFor } from './freshness';

const READ_AT = '2026-11-28T10:00:00.000Z';
const readAt = Date.parse(READ_AT);

describe('freshness', () => {
  it('becomes stale only after the full 24-hour window', () => {
    expect(isStaleAt(READ_AT, readAt + STALE_AFTER_MS)).toBe(false);
    expect(isStaleAt(READ_AT, readAt + STALE_AFTER_MS + 1)).toBe(true);
  });

  it('returns only stale source gaps for the requested city', () => {
    const registry = {
      unavailable: [
        {
          providerId: 'nis-water',
          utility: Utility.Water,
          cityIds: ['nis'],
          lastReadAt: '2026-11-27T10:00:00.000Z',
          unavailableSince: READ_AT
        },
        {
          providerId: 'belgrade-water',
          utility: Utility.Water,
          cityIds: ['beograd'],
          lastReadAt: null,
          unavailableSince: READ_AT
        }
      ]
    } as Registry;

    expect(staleGapsFor(registry, 'nis', readAt + STALE_AFTER_MS)).toEqual([]);
    expect(staleGapsFor(registry, 'nis', readAt + STALE_AFTER_MS + 1)).toHaveLength(1);
  });
});
