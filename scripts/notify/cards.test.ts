import { describe, expect, it } from 'vitest';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { cardsFor, MAX_PAYLOAD_BYTES, onePerOutage, type Pending } from './cards';

const TODAY = '2026-12-24';

function pending(id: string, cityId = 'zemun', cityNameCyrillic = 'Земун', street = 'Главна'): Pending {
  return {
    cityId,
    cityNameCyrillic,
    outage: {
      id,
      utility: Utility.Water,
      kind: OutageKind.Emergency,
      date: TODAY,
      areaLabel: cityNameCyrillic,
      time: { start: '08:00', end: '15:00' },
      streets: [street],
      reason: null,
      note: null,
      sourceUrl: 'https://example.rs'
    }
  };
}

function many(count: number): Pending[] {
  return Array.from({ length: count }, (_, index) =>
    pending(`outage-${index}`, 'zemun', 'Земун', 'Улица Булевар краља Александра '.repeat(6))
  );
}

const bytes = (payload: string) => Buffer.byteLength(payload, 'utf-8');

describe('notification cards', () => {
  it('opens the row of a single outage', () => {
    const [card] = cardsFor([pending('a')], 'sr-latn', TODAY, false);

    expect(JSON.parse(card.payload)).toMatchObject({ url: 'zemun/?outage=a', cityId: 'zemun' });
  });

  it('sends one card per city, and one in all to a reader who asked for that', () => {
    const items = [pending('a'), pending('b', 'bor', 'Бор')];

    expect(cardsFor(items, 'sr-latn', TODAY, false)).toHaveLength(2);
    expect(cardsFor(items, 'sr-latn', TODAY, true)).toHaveLength(1);
  });

  it('says less about each outage before it leaves any out', () => {
    const [card] = cardsFor(many(12), 'sr-cyrl', TODAY, true);

    expect(bytes(card.payload)).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
    expect(JSON.parse(card.payload).entries).toHaveLength(12);
  });

  // The grouped card opens the notifications list, which has only what the card carried.
  // Counted as delivered, the outages that did not fit were never mentioned again.
  it('counts as told only what the grouped card had room for', () => {
    const [card] = cardsFor(many(60), 'sr-cyrl', TODAY, true);
    const { entries } = JSON.parse(card.payload) as { entries: Array<{ outageId: string }> };

    expect(bytes(card.payload)).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.length).toBeLessThan(60);
    expect(card.outageIds).toEqual(entries.map(({ outageId }) => outageId));
  });

  it('counts all of a city as told, since the card opens the page that has them', () => {
    const [card] = cardsFor(many(60), 'sr-cyrl', TODAY, false);

    expect(card.outageIds).toHaveLength(60);
  });

  it('tells about an outage once, from the narrower of two pages', () => {
    const chosen = onePerOutage([pending('a', 'beograd', 'Београд'), pending('a')]);

    expect(chosen.map(({ cityId }) => cityId)).toEqual(['zemun']);
  });
});
