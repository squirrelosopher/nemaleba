import { describe, expect, it } from 'vitest';
import type { City, CityDataset, DailyTotals, SourceGap } from '../../src/lib/domain/city';
import type { Outage, RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { uniqueById } from '../emit/datasetWriter';
import { carriedForward } from './carriedForward';
import { mergeHistory, raisedByLateNews, totalsOn } from './dailyHistory';

const TODAY = '2026-12-24';
const NOTHING = new Set<string>();
const NOW = new Date('2026-12-24T10:00:00Z');

function outage(id: string, overrides: Partial<Outage> = {}): Outage {
  return {
    id,
    utility: Utility.Water,
    kind: OutageKind.Emergency,
    date: TODAY,
    areaLabel: id,
    time: null,
    streets: [],
    reason: null,
    note: null,
    sourceUrl: 'https://example.rs',
    ...overrides
  };
}

function page(id: string, nameCyrillic: string, outages: Outage[]): CityDataset {
  const city: City = { id, nameCyrillic, nameLatin: id, branchCyrillic: 'Београд' };
  return { city, outages, history: [] };
}

function gap(cityIds: string[], unavailableSince = '2026-12-24T09:00:00Z'): SourceGap {
  return { providerId: 'x', utility: Utility.Water, cityIds, lastReadAt: null, unavailableSince };
}

describe('outages of a source that cannot be read now', () => {
  it('keeps those of today and later, and only of the utility that is missing', () => {
    const known = page('cacak', 'Чачак', [
      outage('yesterday', { date: '2026-12-23' }),
      outage('today'),
      outage('tomorrow', { date: '2026-12-25' }),
      outage('power', { utility: Utility.Electricity })
    ]);

    expect(carriedForward([known], [gap(['cacak'])], NOTHING, TODAY, NOW).map((row) => row.areaLabel)).toEqual([
      'today',
      'tomorrow'
    ]);
  });

  it('lets go of them after a day', () => {
    const known = page('cacak', 'Чачак', [outage('today')]);

    expect(carriedForward([known], [gap(['cacak'], '2026-12-23T09:00:00Z')], NOTHING, TODAY, NOW)).toEqual([]);
  });

  it('leaves a city whose source was read alone', () => {
    const known = page('bor', 'Бор', [outage('today')]);

    expect(carriedForward([known], [gap(['cacak'])], NOTHING, TODAY, NOW)).toEqual([]);
  });

  // One of BVK's two pages failed. The faults on the other were read, extended by three
  // hours since, and the old wording must not stand beside the new.
  it('takes the word of a page that was read, whatever else failed', () => {
    const known = page('cacak', 'Чачак', [
      outage('fault', { sourceUrl: 'https://bvk/faults' }),
      outage('planned', { sourceUrl: 'https://bvk/planned' })
    ]);
    const carried = carriedForward([known], [gap(['cacak'])], new Set(['https://bvk/faults']), TODAY, NOW);

    expect(carried.map((row) => row.areaLabel)).toEqual(['planned']);
  });

  // Belgrade's page repeats its municipalities' rows. Taken from there they would be filed
  // under "Београд", get another id, and be announced to every subscriber a second time.
  it('files a row repeated on the wider page under the municipality it came from', () => {
    const row = outage('shared');
    const datasets = [
      page('beograd', 'Београд', [row, outage('own')]),
      page('zemun', 'Земун', [row])
    ];
    const carried = carriedForward(datasets, [gap(['beograd', 'zemun'])], NOTHING, TODAY, NOW);

    expect(carried.map((known) => [known.areaLabel, known.cityNameCyrillic])).toEqual([
      ['shared', 'Земун'],
      ['own', 'Београд']
    ]);
    expect(uniqueById(carried)).toHaveLength(2);
  });
});

describe('today in the history, with a source missing', () => {
  const morning: DailyTotals[] = [{ date: TODAY, electricityOutages: 4, waterOutages: 12 }];
  const night = { date: TODAY, electricityOutages: 5, waterOutages: 0 };

  it('is not lowered by the source that could not be read', () => {
    expect(mergeHistory(morning, night, new Set([Utility.Water]))).toEqual([
      { date: TODAY, electricityOutages: 5, waterOutages: 12 }
    ]);
  });

  it('is replaced when everything was read', () => {
    expect(mergeHistory(morning, night)).toEqual([night]);
  });
});

describe('the days already recorded', () => {
  const raw = (date: string, utility = Utility.Water): RawOutage => {
    const { id, ...row } = outage('Капиџија', { date, utility });
    return { ...row, cityNameCyrillic: 'Крушевац', branchCyrillic: 'Крушевац' };
  };

  it('are raised by outages that were read only after the day had ended', () => {
    const recorded = [
      { date: '2026-12-22', electricityOutages: 3, waterOutages: 0 },
      { date: '2026-12-23', electricityOutages: 1, waterOutages: 0 }
    ];
    const read = [raw('2026-12-22'), raw('2026-12-22'), raw(TODAY)];

    expect(mergeHistory(raisedByLateNews(recorded, read), totalsOn(read, TODAY))).toEqual([
      { date: '2026-12-22', electricityOutages: 3, waterOutages: 2 },
      { date: '2026-12-23', electricityOutages: 1, waterOutages: 0 },
      { date: TODAY, electricityOutages: 0, waterOutages: 1 }
    ]);
  });

  it('are not lowered by a notice the utility has taken down', () => {
    const recorded = [{ date: '2026-12-22', electricityOutages: 3, waterOutages: 5 }];

    expect(raisedByLateNews(recorded, [raw('2026-12-22')])).toEqual(recorded);
  });

  it('do not gain a day nobody recorded', () => {
    expect(raisedByLateNews([], [raw('2026-12-22')])).toEqual([]);
  });

  it('leave today to the run that is reading it', () => {
    const recorded = [{ date: TODAY, electricityOutages: 0, waterOutages: 4 }];
    const read = [raw(TODAY)];

    expect(mergeHistory(raisedByLateNews(recorded, read), totalsOn(read, TODAY))).toEqual([
      { date: TODAY, electricityOutages: 0, waterOutages: 1 }
    ]);
  });
});
