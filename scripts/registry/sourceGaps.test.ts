import { describe, expect, it } from 'vitest';
import type { City, Registry } from '../../src/lib/domain/city';
import { NATIONAL_COVERAGE, type Provider } from '../../src/lib/domain/provider';
import { Utility } from '../../src/lib/domain/utility';
import { gapsFor } from './sourceGaps';

function city(id: string, branchCyrillic: string): City {
  return { id, nameCyrillic: id, nameLatin: id, branchCyrillic };
}

const CITIES = [city('nis', 'Ниш'), city('leskovac', 'Лесковац'), city('beograd', 'Београд')];
const FIRST = '2026-11-28T10:00:00Z';
const NEXT = '2026-11-29T11:00:00Z';

const NAISSUS: Provider = {
  id: 'jkp-naissus-nis',
  utility: Utility.Water,
  nameCyrillic: 'Наиссус',
  phone: '',
  url: '',
  coverage: ['nis']
};

const EPS: Provider = {
  ...NAISSUS,
  id: 'eps',
  utility: Utility.Electricity,
  coverage: NATIONAL_COVERAGE
};

describe('source gaps', () => {
  it('lists the cities a water source covers', () => {
    expect(
      gapsFor(
        [
          {
            provider: NAISSUS,
            branches: null,
            lastReadAt: '2026-11-27T09:12:00Z'
          }
        ],
        CITIES,
        FIRST
      )
    ).toEqual([
      {
        providerId: 'jkp-naissus-nis',
        utility: Utility.Water,
        cityIds: ['nis'],
        lastReadAt: '2026-11-27T09:12:00Z',
        unavailableSince: FIRST
      }
    ]);
  });

  it('narrows a national source to the branches of its unreadable feeds', () => {
    const gaps = gapsFor(
      [
        {
          provider: EPS,
          branches: ['Ниш', 'Лесковац'],
          lastReadAt: null
        }
      ],
      CITIES,
      FIRST
    );

    expect(gaps[0].cityIds).toEqual(['nis', 'leskovac']);
  });

  it('does not inherit an earlier outage when another EPS region fails', () => {
    const first = gapsFor([{ provider: EPS, branches: ['Ниш'], lastReadAt: null }], CITIES, FIRST);
    const previous = { generatedAt: FIRST, cities: CITIES, unavailable: first } as Registry;
    const next = gapsFor(
      [{ provider: EPS, branches: ['Ниш', 'Београд'], lastReadAt: null }],
      CITIES,
      NEXT,
      previous
    );

    expect(next).toMatchObject([
      { cityIds: ['nis'], unavailableSince: FIRST, lastReadAt: null },
      { cityIds: ['beograd'], unavailableSince: NEXT, lastReadAt: FIRST }
    ]);
    expect(gapsFor([], CITIES, NEXT, previous)).toEqual([]);
  });
});
