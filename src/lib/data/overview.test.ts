import { describe, expect, it } from 'vitest';
import type { City, DailySummary, SourceGap } from '$lib/domain/city';
import { Utility } from '$lib/domain/utility';
import { overviewRows, summaryOn } from './overview';

const summary: DailySummary = {
  date: '2026-12-11',
  electricityOutages: 4,
  waterOutages: 1,
  affected: [
    {
      id: 'nis', nameCyrillic: 'Ниш', electricityOutages: 3, waterOutages: 1,
      days: { '2026-12-11': [2, 1], '2026-12-12': [1, 0] }
    },
    {
      id: 'pirot', nameCyrillic: 'Пирот', electricityOutages: 1, waterOutages: 0,
      days: { '2026-12-11': [1, 0] }
    }
  ]
};

const cities: City[] = [
  { id: 'nis', nameCyrillic: 'Ниш', nameLatin: 'Niš', branchCyrillic: 'Ниш' },
  { id: 'novi-sad', nameCyrillic: 'Нови Сад', nameLatin: 'Novi Sad', branchCyrillic: 'Нови Сад' }
];

function gap(utility: Utility, cityIds: string[]): SourceGap {
  return {
    providerId: `${utility}-source`, utility, cityIds,
    lastReadAt: null, unavailableSince: '2026-12-11T08:00:00Z'
  };
}

describe('summaryOn', () => {
  it('drops the days that have passed since the summary was written', () => {
    const today = summaryOn(summary, '2026-12-12');

    expect(today.date).toBe('2026-12-12');
    expect(today.electricityOutages).toBe(1);
    expect(today.waterOutages).toBe(0);
    expect(today.affected.map((city) => city.id)).toEqual(['nis']);
  });

  it('leaves a summary written today as it is', () => {
    expect(summaryOn(summary, '2026-12-11')).toBe(summary);
  });

  it('leaves a summary without per-date counts as it is', () => {
    const legacy = {
      ...summary,
      affected: summary.affected.map(({ days: _days, ...city }) => city)
    };

    expect(summaryOn(legacy, '2026-12-12')).toBe(legacy);
  });
});

describe('overviewRows', () => {
  it('keeps a place whose source could not be read, with nothing counted', () => {
    const rows = overviewRows([], [gap(Utility.Water, ['novi-sad'])], cities);

    expect(rows).toEqual([
      {
        id: 'novi-sad', nameCyrillic: 'Нови Сад', electricityOutages: 0, waterOutages: 0,
        unverified: [Utility.Water]
      }
    ]);
  });

  it('marks the unread utility on a place that also has outages', () => {
    const rows = overviewRows(summary.affected, [gap(Utility.Water, ['nis', 'gone'])], cities);
    const nis = rows.find((row) => row.id === 'nis');

    expect(rows).toHaveLength(2);
    expect(nis?.electricityOutages).toBe(3);
    expect(nis?.unverified).toEqual([Utility.Water]);
  });
});
