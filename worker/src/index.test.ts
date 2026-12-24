import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from './index';

// The real SQL against a real SQLite, through the few calls of D1 the Worker makes. The
// migrations are the ones production has, so a query and the schema cannot drift apart.
const MIGRATIONS = 'worker/migrations';
const ORIGIN = 'https://squirrelosopher.github.io';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';
const KEYS = { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) };

type Environment = Parameters<typeof worker.fetch>[1];

function database() {
  const sqlite = new DatabaseSync(':memory:');

  for (const file of readdirSync(MIGRATIONS).sort()) {
    sqlite.exec(readFileSync(`${MIGRATIONS}/${file}`, 'utf-8'));
  }

  const statement = (sql: string, values: Array<string | number> = []) => ({
    bind: (...bound: Array<string | number>) => statement(sql, bound),
    all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) } })
  });

  return {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: Array<ReturnType<typeof statement>>) => {
      sqlite.exec('BEGIN');

      try {
        for (const each of statements) await each.run();
        sqlite.exec('COMMIT');
      } catch (failure) {
        sqlite.exec('ROLLBACK');
        throw failure;
      }
    }
  };
}

let environment: Environment;
let allowed: boolean;

beforeEach(() => {
  allowed = true;
  environment = {
    SUBSCRIPTIONS: database(),
    WRITE_LIMITER: { limit: async () => ({ success: allowed }) },
    ALLOWED_ORIGIN: `${ORIGIN},https://nemaleba.rs`,
    ADMIN_TOKEN: 'secret',
    COMMENT_SALT: 'salt',
    GITHUB_REPOSITORY: 'owner/repo',
    GITHUB_TOKEN: 'token'
  } as unknown as Environment;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return worker.fetch(
    new Request(`https://push.example${path}`, {
      method,
      headers: { Origin: ORIGIN, 'CF-Connecting-IP': '10.0.0.1', ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
    }) as unknown as Parameters<typeof worker.fetch>[0],
    environment
  );
}

const subscribe = (cities: unknown, endpoint = ENDPOINT) =>
  call('POST', '/push/subscribe', { subscription: { endpoint, keys: KEYS }, cities });

const citiesOf = async (endpoint = ENDPOINT) =>
  (await call('GET', `/push/cities?endpoint=${encodeURIComponent(endpoint)}`)).json();

describe('subscriptions', () => {
  it('replaces what a reader follows, and forgets the reader with the last city', async () => {
    await subscribe(['nis', 'bor']);
    await subscribe(['bor', 'bor', 'cacak']);
    expect(await citiesOf()).toEqual(['bor', 'cacak']);

    await subscribe([]);
    expect(await citiesOf()).toEqual([]);
  });

  it.each([
    ['a path for a city', ['../registry'], ENDPOINT],
    ['more cities than there are reasons for', Array(51).fill('nis'), ENDPOINT],
    ['something that is not a list', 'nis', ENDPOINT],
    ['a private address', ['nis'], 'https://127.0.0.1/x'],
    ['an endpoint without https', ['nis'], 'http://push.example.com/x']
  ])('refuses %s', async (_, cities, endpoint) => {
    expect((await subscribe(cities, endpoint)).status).toBe(400);
  });

  it('refuses a body that is not JSON as the caller\'s mistake', async () => {
    expect((await call('POST', '/push/subscribe', '{')).status).toBe(400);
  });

  it('says it is unavailable when its database is, instead of blaming the caller', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    environment.SUBSCRIPTIONS = {
      prepare: () => {
        throw new Error('D1_ERROR: daily limit exceeded');
      }
    } as unknown as Environment['SUBSCRIPTIONS'];

    expect((await call('GET', '/push/cities?endpoint=x')).status).toBe(503);
  });

  it('stops an address that writes too often, and lets it go on reading', async () => {
    allowed = false;

    expect((await subscribe(['nis'])).status).toBe(429);
    expect((await call('GET', '/comments?city=nis')).status).toBe(200);
  });
});

describe('the list of subscribers', () => {
  const asAdmin = (token: string) => ({ Authorization: `Bearer ${token}` });

  it('is for the collector alone', async () => {
    await subscribe(['nis']);

    expect((await call('GET', '/subscribers?city=nis')).status).toBe(401);
    expect((await call('GET', '/subscribers?city=nis', undefined, asAdmin('wrong!'))).status).toBe(401);
    expect(await (await call('GET', '/subscribers?city=nis', undefined, asAdmin('secret'))).json()).toMatchObject([
      { endpoint: ENDPOINT, preferences: { electricity: true, water: true, grouped: false } }
    ]);
  });

  it('stays closed when the token was never set', async () => {
    environment.ADMIN_TOKEN = undefined as unknown as string;

    expect((await call('GET', '/subscribers/cities', undefined, asAdmin('undefined'))).status).toBe(401);
  });

  it('carries the preferences a reader saved', async () => {
    await subscribe(['nis']);
    await call('POST', '/push/preferences', { endpoint: ENDPOINT, locale: 'en', water: false });

    const [reader] = (await (
      await call('GET', '/subscribers?city=nis', undefined, asAdmin('secret'))
    ).json()) as Array<{ preferences: unknown }>;

    expect(reader.preferences).toEqual({ locale: 'en', electricity: true, water: false, grouped: false });
  });
});

describe('comments', () => {
  const comment = (body: string, token = 'browser') =>
    call('POST', '/comments', { cityId: 'nis', body, token });

  it('shows a comment in its own city only', async () => {
    await comment('Нема воде у Булевару');

    const read = async (city: string) =>
      ((await (await call('GET', `/comments?city=${city}`)).json()) as { comments: unknown[] }).comments;

    expect(await read('nis')).toHaveLength(1);
    expect(await read('bor')).toHaveLength(0);
  });

  it('takes two an hour from a browser, and ten from an address that keeps changing browsers', async () => {
    const statuses = [];

    for (let index = 0; index < 3; index += 1) statuses.push((await comment('x')).status);
    for (let index = 0; index < 9; index += 1) statuses.push((await comment('x', `other-${index}`)).status);

    expect(statuses).toEqual([200, 200, 429, ...Array(8).fill(200), 429]);
  });

  it('refuses links and empty text', async () => {
    expect((await comment('види www.example.com')).status).toBe(422);
    expect((await comment('   ')).status).toBe(400);
  });
});

describe('the clock', () => {
  const at = (cron: string) =>
    worker.scheduled({ cron } as Parameters<typeof worker.scheduled>[0], environment);

  it('starts the collection on its slots, and only sweeps comments on the other', async () => {
    const fetcher = vi.fn(async (..._: unknown[]) => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetcher);

    await at('17 * * * *');
    expect(fetcher).not.toHaveBeenCalled();

    await at('10 3-9 * * *');
    expect(fetcher.mock.calls[0][0]).toBe(
      'https://api.github.com/repos/owner/repo/actions/workflows/refresh.yml/dispatches'
    );
  });

  it('reports a refused token without failing', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', async () => new Response('Bad credentials', { status: 401 }));

    await at('10 3-9 * * *');
    expect(reported).toHaveBeenCalledWith(expect.stringContaining('401'));
  });
});

it('answers the site it is meant for, and names no other origin', async () => {
  const from = async (origin: string) =>
    (await call('OPTIONS', '/comments', undefined, { Origin: origin })).headers.get(
      'Access-Control-Allow-Origin'
    );

  expect(await from('https://nemaleba.rs')).toBe('https://nemaleba.rs');
  expect(await from('https://evil.example')).toBe(ORIGIN);
});
