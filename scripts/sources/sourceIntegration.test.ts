import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Utility } from '../../src/lib/domain/utility';
import { CAPTURES } from '../dev/sourceFixtures';
import type { SourceHealth } from '../registry/sourceHealth';
import { BvkBeogradSource } from './bvkBeograd';
import { checkSource } from './checkSource';
import { collectFrom } from './collectSource';
import { JkpGornjiMilanovacSource } from './jkpGornjiMilanovac';
import { NaissusNisSource } from './naissusNis';
import { SOURCES } from './outageSources';
import { VodovodCacakSource } from './vodovodCacak';
import { VodovodLeskovacSource } from './vodovodLeskovac';
import { VodovodPozarevacSource } from './vodovodPozarevac';

const bodies = new Map(CAPTURES.map(({ url, name }) => [
  url, readFileSync(`data/fixtures/${name}`, 'utf-8')
]));
const quietEps = readFileSync('data/fixtures/eps-nis.html', 'utf-8');
const EPS_FEED = /^https:\/\/elektrodistribucija\.rs\/planirana-iskljucenja-(?:beograd\/|srbija\/(?:Kragujevac|Kraljevo|Nis|NoviSad)_)Dan_[0-3]_Iskljucenja\.htm$/;
const adapterCases = SOURCES.map((source) => ({ id: source.id, source }));

function host(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

function useFetch(reply: (url: string) => Response) {
  const fetcher = vi.fn(async (url: string) => reply(url));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('source adapters with captured HTTP responses', () => {
  it.each(adapterCases)('$id requests and parses its feeds', async ({ source }) => {
    const fetcher = useFetch((url) => {
      const body = bodies.get(url);
      if (body !== undefined) return new Response(body);
      // Only Belgrade and one quiet Niš feed were captured. Exercise the request
      // pattern for the remaining region/day pairs with the known empty response.
      if (EPS_FEED.test(url)) return new Response(quietEps);
      return new Response(null, { status: 404, statusText: 'No fixture for this URL' });
    });

    const { outages, unreadable } = await collectFrom(source);
    const expected = CAPTURES.filter(({ url }) => host(url) === host(source.provider.url));
    const requested = fetcher.mock.calls.map(([url]) => url);

    expect(unreadable).toEqual([]);
    expect(expected.length).toBeGreaterThan(0);
    expect(requested).toEqual(expect.arrayContaining(expected.map(({ url }) => url)));
    expect(new Set(requested).size).toBe(source.utility === Utility.Electricity ? 20 : expected.length);
    expect(outages.length).toBeGreaterThan(0);
    for (const row of outages) {
      expect(row.utility).toBe(source.utility);
      expect(row.sourceUrl).toMatch(/^https?:\/\//);
    }
  });
});

describe('live diagnostics with simulated upstream responses', () => {
  it('includes the underlying network error code in the diagnostic details', async () => {
    const fetcher = useFetch(() => {
      const cause = Object.assign(new Error('socket closed'), { code: 'ECONNRESET' });
      throw new TypeError('fetch failed', { cause });
    });

    await expect(checkSource(new NaissusNisSource(), {})).resolves.toMatchObject({
      status: 'unreadable feed',
      entries: 0,
      details: [expect.stringContaining('fetch failed (ECONNRESET)')]
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([new JkpGornjiMilanovacSource(), new VodovodCacakSource()])(
    '$id retries a connection timeout and parses the response',
    async (source) => {
      const fetcher = useFetch((url) => new Response(bodies.get(url)));
      fetcher.mockRejectedValueOnce(new TypeError('fetch failed', {
        cause: { code: 'UND_ERR_CONNECT_TIMEOUT' }
      }));

      const result = await checkSource(source, {});

      expect(result.status).toBe('readable');
      expect(result.entries).toBeGreaterThan(0);
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(fetcher.mock.calls[1][0]).toBe(fetcher.mock.calls[0][0]);
    }
  );

  it('reports an unreadable feed after two connection timeouts', async () => {
    const fetcher = useFetch(() => {
      throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
    });

    await expect(checkSource(new JkpGornjiMilanovacSource(), {})).resolves.toMatchObject({
      status: 'unreadable feed',
      details: [expect.stringContaining('fetch failed (UND_ERR_CONNECT_TIMEOUT)')]
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('gives the retry a fresh deadline after the first attempt is aborted', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(async (_url, options) => new Promise<Response>((_, reject) => {
        const signal = options?.signal;
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      }))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal('fetch', fetcher);

    const result = checkSource(new JkpGornjiMilanovacSource(), {});
    await vi.advanceTimersByTimeAsync(30_000);

    await expect(result).resolves.toMatchObject({ status: 'readable, no rows' });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(false);
  });

  it.each([new VodovodLeskovacSource(), new VodovodPozarevacSource()])(
    '$id reports an HTTP failure instead of a quiet day',
    async (source) => {
      const fetcher = useFetch(() => new Response(null, { status: 503 }));
      await expect(checkSource(source, {})).resolves.toMatchObject({
        status: 'unreadable feed', entries: 0
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  );

  it('reports a broken feed while preserving the count from a readable feed', async () => {
    useFetch((url) => url.includes('/planirani-radovi/')
      ? new Response(null, { status: 503 })
      : new Response(bodies.get(url)));
    const result = await checkSource(new BvkBeogradSource(), {});

    expect(result.status).toBe('unreadable feed');
    expect(result.entries).toBeGreaterThan(0);
    expect(result.details).toEqual([expect.stringContaining('503')]);
  });

  it('reports a planned-works toggle that lists outages but yields none', async () => {
    const changedToggle =
      `<p data-title="10.09.2026. Планирани радови">10.09.2026.</p><div class='toggle_wrap'>` +
      `<div class='toggle_content x' ><p>Радови.</p><ul><li>Улица 1</li></ul></div></div></div>`;
    useFetch((url) =>
      new Response(url.includes('/planirani-radovi/') ? changedToggle : bodies.get(url))
    );
    const result = await checkSource(new BvkBeogradSource(), {});

    expect(result.status).toBe('unreadable feed');
    expect(result.entries).toBeGreaterThan(0);
    expect(result.details).toEqual([expect.stringContaining('yielded no rows')]);
  });

  it('reports an upstream HTML response to a JSON request as unreadable', async () => {
    useFetch(() => new Response('<html>Temporarily unavailable</html>'));

    await expect(checkSource(new NaissusNisSource(), {})).resolves.toMatchObject({
      status: 'unreadable feed', entries: 0,
      details: [expect.stringContaining('response was not JSON')]
    });
  });

  it('reports a collection exception without passing it off as a transport error', async () => {
    useFetch(() => Response.json({}));

    await expect(checkSource(new NaissusNisSource(), {})).resolves.toMatchObject({
      status: 'collection error', entries: null,
      details: [expect.stringContaining('jkp-naissus-nis')]
    });
  });

  it('distinguishes a readable zero from a regression', async () => {
    useFetch(() => Response.json([]));
    const source = new NaissusNisSource();
    const previous: SourceHealth = {
      [source.id]: { entries: 3, lastNonEmpty: '2026-11-28' }
    };

    await expect(checkSource(source, {})).resolves.toMatchObject({
      status: 'readable, no rows', entries: 0
    });
    await expect(checkSource(source, previous)).resolves.toMatchObject({
      status: 'unexpected zero', entries: 0,
      details: [expect.stringContaining('previously 3')]
    });
  });
});
