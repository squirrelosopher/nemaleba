import { describe, expect, it } from 'vitest';
import { Utility } from '$lib/domain/utility';
import type { Registry } from '$lib/domain/city';
import { isStaleAt, STALE_AFTER_MS, staleGapsFor, staleSourcesAcross } from './freshness';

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

describe('staleSourcesAcross', () => {
  const regional = (cityIds: string[], lastReadAt: string | null, unavailableSince = READ_AT) => ({
    providerId: 'eps', utility: Utility.Electricity, cityIds, lastReadAt, unavailableSince
  });

  it('names each stale source once, with its oldest read', () => {
    const stale = staleSourcesAcross(
      [regional(['nis'], '2026-11-27T10:00:00.000Z'), regional(['pirot'], '2026-11-26T10:00:00.000Z')],
      readAt + STALE_AFTER_MS + 1
    );

    expect(stale).toHaveLength(1);
    expect(stale[0].lastReadAt).toBe('2026-11-26T10:00:00.000Z');
    expect(stale[0].cityIds).toEqual(['nis', 'pirot']);
  });

  it('ignores gaps that are still within the threshold', () => {
    expect(staleSourcesAcross([regional(['nis'], null)], readAt)).toEqual([]);
  });
});
