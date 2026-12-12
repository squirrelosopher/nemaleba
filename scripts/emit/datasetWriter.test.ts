import { describe, expect, it } from 'vitest';
import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { uniqueById } from './datasetWriter';

const outage: RawOutage = {
  utility: Utility.Water,
  kind: OutageKind.Planned,
  date: '2026-04-16',
  cityNameCyrillic: 'Инђија',
  branchCyrillic: 'Инђија',
  areaLabel: 'Марадик',
  time: { start: '08:00', end: '14:00' },
  streets: [],
  reason: null,
  note: null,
  sourceUrl: 'https://example.test/x'
};

describe('counting outages', () => {
  // The homepage counted an announcement filed under two categories twice; the city page,
  // which keys rows by id, showed it once.
  it('counts one announcement read twice once', () => {
    expect(uniqueById([outage, { ...outage, kind: OutageKind.Emergency }])).toHaveLength(1);
    expect(uniqueById([outage, { ...outage, areaLabel: 'Нови Карловци' }])).toHaveLength(2);
  });
});
