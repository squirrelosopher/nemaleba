import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { searchStreets, streetNamed } from './streetSearch';

// The shards the pipeline writes, read off disk. Using the real index rather than a
// fixture is deliberate: the thing worth checking is that a reader's typing reaches a
// street that exists, and a handmade shard cannot say whether it does.
const served = (async (path: string) => {
  try {
    return {
      ok: true,
      json: async () => JSON.parse(readFileSync(`static${String(path)}`, 'utf-8'))
    };
  } catch {
    return { ok: false, status: 404, json: async () => [] };
  }
}) as unknown as typeof fetch;

describe('searching for a street', () => {
  it('finds one typed in either script', async () => {
    const latin = await searchStreets(served, '', 'koste abrasevica');
    const cyrillic = await searchStreets(served, '', 'Косте Абрашевића');

    expect(latin.length).toBeGreaterThan(0);
    expect(latin).toEqual(cyrillic);
  });

  // A street name is rarely unique, so the same query has to come back in the same order
  // every time rather than in whatever order the register happened to be walked.
  it('orders the cities a repeated name belongs to', async () => {
    const once = await searchStreets(served, '', 'zeleznicka');
    const twice = await searchStreets(served, '', 'zeleznicka');

    expect(once).toEqual(twice);
    expect(once.map((hit) => hit.cityId)).toEqual([...once.map((hit) => hit.cityId)].sort());
  });

  // With dozens of Njegoševas and room for six, the alphabet decided which cities were
  // offered, and Zemun's was never one of them.
  it('puts the street of the city the reader is on first', async () => {
    const elsewhere = await searchStreets(served, '', 'njegoseva');
    const near = await searchStreets(served, '', 'njegoseva', { nearCityId: 'zemun' });

    expect(elsewhere.map((hit) => hit.cityId)).not.toContain('zemun');
    expect(near[0]).toEqual({ name: 'Његошева', cityId: 'zemun' });
  });

  it('narrows to a city named after a comma', async () => {
    const hits = await searchStreets(served, '', 'Njegoševa, Zem');

    expect(hits).toEqual([{ name: 'Његошева', cityId: 'zemun' }]);
  });

  it('reaches a street by a later word of its name', async () => {
    const hits = await searchStreets(served, '', 'misica', { limit: 50 });

    expect(hits.map((hit) => hit.name)).toContain('Војводе Мишића');
  });

  it('ranks a name that begins with the query above one that only contains it', async () => {
    const names = (await searchStreets(served, '', 'misic', { limit: 500 })).map((hit) => hit.name);

    expect(names.indexOf('Мишићева')).toBeGreaterThanOrEqual(0);
    expect(names.indexOf('Мишићева')).toBeLessThan(names.indexOf('Војводе Мишића'));
  });

  it('says nothing until enough has been typed to mean something', async () => {
    expect(await searchStreets(served, '', 'be')).toEqual([]);
  });

  it('is quiet about a letter no street begins with', async () => {
    expect(await searchStreets(served, '', 'qqqq')).toEqual([]);
  });
});

describe('turning a slug back into a name', () => {
  it('answers with the register spelling', async () => {
    expect(await streetNamed(served, '', 'zvezdara', 'koste-abrasevica')).toBe(
      'Косте Абрашевића'
    );
  });

  it('has nothing for a street that city does not have', async () => {
    expect(await streetNamed(served, '', 'zvezdara', 'ne-postoji')).toBeNull();
  });

  // The same slug in another municipality is another street, and answering for it would
  // put one city's outages under another city's address.
  it('does not answer across cities', async () => {
    expect(await streetNamed(served, '', 'kanjiza', 'koste-abrasevica')).toBeNull();
  });
});

describe('a street index that could not be fetched', () => {
  const offline = (async () => {
    throw new TypeError('Failed to fetch');
  }) as unknown as typeof fetch;

  it('is not remembered as a street that does not exist', async () => {
    await expect(streetNamed(offline, '/offline', 'nis', 'njegoseva')).rejects.toThrow();
    expect(await searchStreets(offline, '/offline', 'njegoseva')).toEqual([]);

    const back = (async (path: string) =>
      served(String(path).replace('/offline', ''))) as unknown as typeof fetch;

    expect(await streetNamed(back, '/offline', 'zvezdara', 'koste-abrasevica')).toBe(
      'Косте Абрашевића'
    );
  });

  it('treats a server error as a failure rather than an empty letter', async () => {
    const failing = (async () => ({ ok: false, status: 503 })) as unknown as typeof fetch;

    await expect(streetNamed(failing, '/failing', 'nis', 'njegoseva')).rejects.toThrow();
  });
});
