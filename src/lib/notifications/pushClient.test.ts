import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NotificationPreferences } from './preferences';
import {
  loadPreferences,
  PushState,
  SaveOutcome,
  subscribedCities,
  subscribeToCity,
  unsubscribeFromCity,
  updateLocale
} from './pushClient';
import type { PushRecord } from './pushRecord';

// A push service may hand the browser a new subscription at any moment, and then the
// Worker knows the reader by nothing. These are the visits after that.
const OLD = 'https://push.service/old';
const NEW = 'https://push.service/new';
const NO_WATER: NotificationPreferences = {
  locale: 'sr-latn',
  electricity: true,
  water: false,
  grouped: false
};

let record: PushRecord | null;
let accepts: boolean;
const worker = { cities: [] as string[], preferences: null as NotificationPreferences | null };

vi.mock('./pushRecord', () => ({
  readPushRecord: async () => record,
  writePushRecord: async (base: Partial<PushRecord>, changes: Partial<PushRecord>) => {
    record = { endpoint: null, cities: [], preferences: null, ...record, ...base, ...changes } as PushRecord;
  }
}));

beforeEach(() => {
  record = { api: '', applicationServerKey: '', endpoint: OLD, cities: ['nis', 'bor'], preferences: NO_WATER };
  accepts = true;
  worker.cities = [];
  worker.preferences = null;

  const storage = new Map<string, string>();
  const registration = { pushManager: { getSubscription: async () => ({ endpoint: NEW }) } };

  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value)
  });
  vi.stubGlobal('window', { PushManager: class {}, Notification: class {} });
  vi.stubGlobal('Notification', { requestPermission: async () => 'granted' });
  vi.stubGlobal('navigator', { serviceWorker: { ready: Promise.resolve(registration) } });
  vi.stubGlobal('fetch', async (url: string, options?: { method?: string; body?: string }) => {
    if (options?.method === 'POST') {
      if (!accepts) return new Response(null, { status: 503 });
      const body = JSON.parse(options.body ?? '{}');
      if (url.endsWith('/push/subscribe')) worker.cities = body.cities;
      else worker.preferences = { ...body, endpoint: undefined };
      return Response.json({ ok: true });
    }

    return Response.json(
      url.includes('/push/cities')
        ? worker.cities
        : (worker.preferences ?? { locale: 'sr-latn', electricity: true, water: true, grouped: false })
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('after the push service replaced the subscription', () => {
  it('gives the Worker the cities and the preferences back', async () => {
    expect(await subscribedCities()).toEqual(['nis', 'bor']);
    expect(worker).toMatchObject({ cities: ['nis', 'bor'], preferences: { water: false } });
    expect(record).toMatchObject({ endpoint: NEW, cities: ['nis', 'bor'] });
  });

  it('keeps what it has to recover from until the Worker has taken it', async () => {
    accepts = false;

    expect(await subscribedCities()).toEqual([]);
    expect(record).toMatchObject({ endpoint: OLD, cities: ['nis', 'bor'] });

    accepts = true;
    expect(await subscribedCities()).toEqual(['nis', 'bor']);
  });

  it('does not take the defaults of an unknown endpoint for the reader\'s choice', async () => {
    expect(await loadPreferences()).toMatchObject({ water: false });
    expect(record?.preferences).toMatchObject({ water: false });
  });

  it('shows the kept preferences while the Worker cannot be told', async () => {
    accepts = false;

    expect(await loadPreferences()).toMatchObject({ water: false });
    expect(record).toMatchObject({ endpoint: OLD, preferences: { water: false } });
  });

  // Following Čačak or dropping Bor sends the whole list. With the old one not recovered yet
  // that list was empty, and the reader lost Niš over it.
  it('changes nothing until the old list is recovered', async () => {
    accepts = false;

    expect(await subscribeToCity('cacak', 'sr-latn')).toBe(PushState.Failed);
    expect(await unsubscribeFromCity('bor')).toBe(PushState.Failed);
    expect(record).toMatchObject({ endpoint: OLD, cities: ['nis', 'bor'] });

    accepts = true;
    expect(await subscribeToCity('cacak', 'sr-latn')).toBe(PushState.Subscribed);
    expect(worker).toMatchObject({ cities: ['nis', 'bor', 'cacak'], preferences: { water: false } });
  });

  it('leaves an unchanged endpoint with nothing followed alone', async () => {
    record = { ...record!, endpoint: NEW };

    expect(await subscribedCities()).toEqual([]);
    expect(worker.cities).toEqual([]);
  });
});

it('does not save defaults over preferences it could not read', async () => {
  record = { ...record!, endpoint: NEW };
  worker.preferences = NO_WATER;
  const answer = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) =>
    options?.method === 'POST' ? answer(url, options) : new Response(null, { status: 503 })
  );

  expect(await updateLocale('en')).toBe(SaveOutcome.Failed);
  expect(worker.preferences).toEqual(NO_WATER);
});
