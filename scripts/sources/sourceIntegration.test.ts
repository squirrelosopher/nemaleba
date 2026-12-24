import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NATIONAL_COVERAGE } from '../../src/lib/domain/provider';
import { Utility } from '../../src/lib/domain/utility';
import { toSlug } from '../../src/lib/text/serbianScript';
import { CAPTURES } from '../dev/sourceFixtures';
import { canonicalMunicipality } from '../registry/cityRollup';
import { Fault, type SourceHealth } from '../registry/sourceHealth';
import { isoDate } from '../time/serbianDate';
import { BvkBeogradSource } from './bvkBeograd';
import { EpsDistribucijaSource } from './epsDistribucija';
import { checkSource } from './checkSource';
import { collectFrom, cutOff } from './collectSource';
import { JkpGornjiMilanovacSource } from './jkpGornjiMilanovac';
import { NaissusNisSource } from './naissusNis';
import { SOURCES } from './outageSources';
import type { OutageSource } from './OutageSource';
import { VodovodCacakSource } from './vodovodCacak';
import { VodovodLeskovacSource } from './vodovodLeskovac';
import { VodovodPozarevacSource } from './vodovodPozarevac';
import { VodovodUziceSource } from './vodovodUzice';

const bodies = new Map(CAPTURES.map(({ url, name }) => [
  url, readFileSync(`data/fixtures/${name}`, 'utf-8')
]));
const quietEps = readFileSync('data/fixtures/eps-nis.html', 'utf-8');
// The page for day N carries the date of today plus N, whatever is on it.
function quietEpsFor(url: string): string {
  const day = Number(url.match(/Dan_(\d)/)?.[1] ?? 0);
  const [year, month, date] = isoDate(day).split('-');

  return quietEps.replace(/\d{1,2}\.\d{1,2}\.\d{4}/g, `${date}.${month}.${year}`);
}

const EPS_FEED = /^https:\/\/elektrodistribucija\.rs\/planirana-iskljucenja-(?:beograd\/|srbija\/(?:Kragujevac|Kraljevo|Nis|NoviSad)_)Dan_[0-3]_Iskljucenja\.htm$/;
const adapterCases = SOURCES.map((source) => ({ id: source.id, source }));

function host(url: string): string {
  return new URL(url).hostname.replace(/^www\./, '');
}

function useFetch(reply: (url: string) => Response) {
  // BVK is asked at an address its cache has not seen; the captures know the plain one.
  const fetcher = vi.fn(async (url: string) => reply(url.replace(/\?fresh=\d+$/, '')));
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}

// The captures are from this day, and a source is judged by how old its newest
// announcement is, so the clock has to stand where they were taken.
const CAPTURED_AT = new Date('2026-09-09T08:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ now: CAPTURED_AT, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

function check(source: OutageSource, previous: SourceHealth = {}) {
  return withoutPauses(checkSource(source, previous));
}

// Lets the pauses between attempts pass at once, while real responses are still read.
async function withoutPauses<T>(started: Promise<T>): Promise<T> {
  let settled = false;
  const work = started.finally(() => {
    settled = true;
  });

  while (!settled) {
    await vi.advanceTimersByTimeAsync(5_000);
    await new Promise((resolve) => setImmediate(resolve));
  }

  return work;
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
      if (EPS_FEED.test(url)) return new Response(quietEpsFor(url));
      return new Response(null, { status: 404, statusText: 'No fixture for this URL' });
    });

    const { outages, unreadable } = await collectFrom(source);
    const expected = CAPTURES.filter(({ url }) => host(url) === host(source.provider.url));
    const requested = fetcher.mock.calls.map(([url]) => url.replace(/\?fresh=\d+$/, ''));

    expect(unreadable).toEqual([]);
    expect(expected.length).toBeGreaterThan(0);
    expect(requested).toEqual(expect.arrayContaining(expected.map(({ url }) => url)));
    expect(new Set(requested).size).toBe(source.utility === Utility.Electricity ? 20 : expected.length);
    expect(outages.length).toBeGreaterThan(0);
    for (const row of outages) {
      // A city a source writes for and does not claim is never told when it goes dark.
      const { coverage } = source.provider;
      const municipality = canonicalMunicipality(row.branchCyrillic, row.cityNameCyrillic);
      if (coverage !== NATIONAL_COVERAGE) expect(coverage).toContain(toSlug(municipality));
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

    await expect(check(new NaissusNisSource())).resolves.toMatchObject({
      status: 'unreadable feed',
      entries: 0,
      details: [expect.stringContaining('fetch failed (ECONNRESET)')]
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it.each([new JkpGornjiMilanovacSource(), new VodovodCacakSource()])(
    '$id retries a connection timeout and parses the response',
    async (source) => {
      const fetcher = useFetch((url) => new Response(bodies.get(url)));
      fetcher.mockRejectedValueOnce(new TypeError('fetch failed', {
        cause: { code: 'UND_ERR_CONNECT_TIMEOUT' }
      }));

      const result = await check(source);

      expect(result.status).toBe('readable');
      expect(result.entries).toBeGreaterThan(0);
      expect(fetcher).toHaveBeenCalledTimes(2);
      expect(fetcher.mock.calls[1][0]).toBe(fetcher.mock.calls[0][0]);
    }
  );

  it('reports an unreadable feed after three connection timeouts', async () => {
    const fetcher = useFetch(() => {
      throw new TypeError('fetch failed', { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
    });

    await expect(check(new JkpGornjiMilanovacSource())).resolves.toMatchObject({
      status: 'unreadable feed',
      details: [expect.stringContaining('fetch failed (UND_ERR_CONNECT_TIMEOUT)')]
    });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('gives the retry a fresh deadline after the first attempt is aborted', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockImplementationOnce(async (_url, options) => new Promise<Response>((_, reject) => {
        const signal = options?.signal;
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      }))
      .mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal('fetch', fetcher);

    await expect(check(new JkpGornjiMilanovacSource())).resolves.toMatchObject({ status: 'readable, no rows' });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(false);
  });

  it.each([new VodovodLeskovacSource(), new VodovodPozarevacSource()])(
    '$id reports an HTTP failure instead of a quiet day',
    async (source) => {
      const fetcher = useFetch(() => new Response(null, { status: 503 }));
      await expect(check(source)).resolves.toMatchObject({
        status: 'unreadable feed', entries: 0
      });
      expect(fetcher).toHaveBeenCalledTimes(3);
    }
  );

  it('does not ask again for a page that is gone', async () => {
    const fetcher = useFetch(() => new Response(null, { status: 404, statusText: 'Not Found' }));

    await expect(check(new JkpGornjiMilanovacSource())).resolves.toMatchObject({
      status: 'unreadable feed'
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  // The page Belgrade was read from until 24 December: it answered, it parsed, and it was
  // three months old.
  it('does not take a copy that stopped being updated at its word', async () => {
    vi.setSystemTime(new Date('2026-12-24T08:00:00Z'));
    useFetch((url) => new Response(bodies.get(url)));

    await expect(collectFrom(new BvkBeogradSource())).resolves.toMatchObject({
      fault: Fault.Frozen,
      unreadable: [expect.stringContaining('newest announcement is from 2026-09')]
    });
  });

  // One fresh page used to vouch for a frozen one beside it.
  it('judges the age of each page of a source by itself', async () => {
    vi.setSystemTime(new Date('2026-12-24T08:00:00Z'));
    const tomorrow =
      `<h1>Планирани радови</h1><p data-title="25.12.2026. Радови у општини Врачар"></p><div class='toggle_content'>` +
      `<p>Без воде ће остати потрошачи у улици Главној.</p></div></div>`;
    useFetch((url) => new Response(url.includes('/planirani-radovi/') ? tomorrow : bodies.get(url)));

    await expect(collectFrom(new BvkBeogradSource())).resolves.toMatchObject({ fault: Fault.Frozen });
  });

  it('names the cities behind the one EPS region that serves an old page', async () => {
    useFetch((url) =>
      new Response(url.includes('/Nis_') ? quietEps.replace(/2026/g, '2025') : quietEpsFor(url))
    );
    const result = await collectFrom(new EpsDistribucijaSource());

    expect(result.fault).toBe(Fault.Frozen);
    expect(result.branches).toContain('Лесковац');
    expect(result.branches).not.toContain('Београд');
  });

  // 24 December: ten waterworks behind one firewall refused a run and an eleventh timed out.
  // The electricity had been read, and nothing was published.
  it('publishes what it could read, however many of the others refuse', async () => {
    const electricity = new EpsDistribucijaSource();
    useFetch((url) =>
      EPS_FEED.test(url)
        ? new Response(quietEpsFor(url))
        : new Response('<html>One moment, please...</html>')
    );
    const runs = [await collectFrom(electricity)];

    for (const source of [new NaissusNisSource(), new VodovodCacakSource()]) {
      runs.push(await withoutPauses(collectFrom(source)));
    }

    expect(runs.map(({ fault }) => fault)).toEqual([null, Fault.Unreachable, Fault.Unreachable]);
    expect(cutOff(runs)).toBe(false);
    expect(cutOff(runs.slice(1))).toBe(true);
  });

  // A page and not a parser: the same answer to a JSON source was always told apart.
  it.each([new VodovodUziceSource(), new VodovodLeskovacSource(), new BvkBeogradSource()])(
    '$id does not take a firewall\'s waiting page for a page that changed shape',
    async (source) => {
      useFetch(() => new Response(
        '<html><head><title></title><script>(function(){ setTimeout(function(){ window.location.reload(); }, 5000); }())</script></head><body>One moment, please...</body></html>'
      ));

      await expect(withoutPauses(collectFrom(source))).resolves.toMatchObject({
        fault: Fault.Unreachable,
        unreadable: expect.arrayContaining([expect.stringContaining('waiting page')])
      });
    }
  );

  it('reports a parser failure as that source\'s fault, and not by throwing', async () => {
    useFetch(() => new Response('<h3>Kvar na mreži - bez datuma</h3><p>Busije</p>'));

    await expect(collectFrom(new VodovodPozarevacSource())).resolves.toMatchObject({
      fault: Fault.Parser,
      outages: []
    });
  });

  it('reports a broken feed while preserving the count from a readable feed', async () => {
    useFetch((url) => url.includes('/planirani-radovi/')
      ? new Response(null, { status: 503 })
      : new Response(bodies.get(url)));
    const result = await check(new BvkBeogradSource());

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
    const result = await check(new BvkBeogradSource());

    expect(result.status).toBe('unreadable feed');
    expect(result.entries).toBeGreaterThan(0);
    expect(result.details).toEqual([expect.stringContaining('yielded no rows')]);
  });

  it('reports an upstream HTML response to a JSON request as unreadable', async () => {
    useFetch(() => new Response('<html>Temporarily unavailable</html>'));

    await expect(check(new NaissusNisSource())).resolves.toMatchObject({
      status: 'unreadable feed', entries: 0,
      details: [expect.stringContaining('response was not JSON')]
    });
  });

  it('reports a collection exception without passing it off as a transport error', async () => {
    useFetch(() => Response.json({}));

    await expect(check(new NaissusNisSource())).resolves.toMatchObject({
      status: 'collection error', entries: null,
      details: [expect.stringContaining('parser failed')]
    });
  });

  it('distinguishes a readable zero from a regression', async () => {
    useFetch(() => Response.json([]));
    const source = new NaissusNisSource();
    const previous: SourceHealth = {
      [source.id]: { entries: 3, lastNonEmpty: '2026-11-28' }
    };

    await expect(check(source)).resolves.toMatchObject({
      status: 'readable, no rows', entries: 0
    });
    await expect(check(source, previous)).resolves.toMatchObject({
      status: 'unexpected zero', entries: 0,
      details: [expect.stringContaining('previously 3')]
    });
  });
});
