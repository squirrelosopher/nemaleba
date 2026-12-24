import { base } from '$app/paths';
import { env } from '$env/dynamic/public';
import {
  DEFAULT_PREFERENCES,
  normalisePreferences,
  type NotificationPreferences
} from './preferences';
import { readPushRecord, writePushRecord, type PushRecord } from './pushRecord';

export const PushState = {
  Unsupported: 'unsupported',
  NeedsHomeScreen: 'needs-home-screen',
  NotConfigured: 'not-configured',
  Idle: 'idle',
  Working: 'working',
  Subscribed: 'subscribed',
  Blocked: 'blocked',
  Failed: 'failed'
} as const;

export type PushState = (typeof PushState)[keyof typeof PushState];

const SUBSCRIBED_CITIES_KEY = 'nemaleba:cities';

export const SaveOutcome = {
  Saved: 'saved',
  /** Preferences are kept with a subscription, and this browser has none to keep them. */
  NotSubscribed: 'not-subscribed',
  Failed: 'failed'
} as const;

export type SaveOutcome = (typeof SaveOutcome)[keyof typeof SaveOutcome];

function endpoint(): string {
  return env.PUBLIC_API_ENDPOINT ?? '';
}

function applicationServerKey(): string {
  return env.PUBLIC_VAPID_KEY ?? '';
}

export function isConfigured(): boolean {
  return endpoint().length > 0 && applicationServerKey().length > 0;
}

function remember(changes: Partial<PushRecord>): Promise<void> {
  return writePushRecord({ api: endpoint(), applicationServerKey: applicationServerKey() }, changes);
}

export function isSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function decodeKey(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function readSubscribedCities(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SUBSCRIBED_CITIES_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
}

function writeSubscribedCities(cities: string[]): void {
  try {
    localStorage.setItem(SUBSCRIBED_CITIES_KEY, JSON.stringify(cities));
  } catch {
    return;
  }
}

export function isCachedSubscription(cityId: string): boolean {
  return readSubscribedCities().includes(cityId);
}

async function existingSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export async function subscribedCities(): Promise<string[]> {
  if (!isSupported() || !isConfigured()) {
    return [];
  }

  const subscription = await existingSubscription();

  if (!subscription) {
    writeSubscribedCities([]);
    return [];
  }

  const query = encodeURIComponent(subscription.endpoint);
  const response = await fetch(`${endpoint()}/push/cities?endpoint=${query}`);

  if (!response.ok) {
    return readSubscribedCities();
  }

  const cities = await recovered(subscription, (await response.json()) as string[]);

  // Not recovered yet. The record of what the old subscription followed is all there is to
  // recover from, so it is left alone for the next visit to try again; overwritten with
  // this empty list, it took the reader's cities with it.
  if (cities === null) {
    return [];
  }

  writeSubscribedCities(cities);
  await remember({ endpoint: subscription.endpoint, cities });

  return cities;
}

async function replacedRecord(subscription: PushSubscription): Promise<PushRecord | null> {
  const record = await readPushRecord();
  const replaced = record?.endpoint && record.endpoint !== subscription.endpoint;

  return replaced && record.cities.length > 0 ? record : null;
}

/**
 * The push service replaced this browser's subscription and the service worker could not
 * tell the Worker (it was offline, or the worker was an older one). The Worker then knows
 * the new endpoint by nothing, while the record still lists what the old one followed.
 * Those cities are sent again under the new endpoint, so the reader is not silently cut
 * off. An endpoint that has not changed is left alone: an empty list there is the
 * reader's own doing.
 *
 * Answers what the Worker now has, or null when there is something to recover and it could
 * not be done.
 */
async function recovered(
  subscription: PushSubscription,
  cities: string[]
): Promise<string[] | null> {
  const record = cities.length > 0 ? null : await replacedRecord(subscription);

  if (!record) {
    return cities;
  }

  try {
    if (record.preferences) {
      const kept = { endpoint: subscription.endpoint, ...record.preferences };

      // First, so a reader who turned water off is not sent any in between.
      if (!(await send('/push/preferences', kept))) {
        return null;
      }
    }

    return (await send('/push/subscribe', { subscription, cities: record.cities }))
      ? record.cities
      : null;
  } catch {
    return null;
  }
}

export async function registerServiceWorker(): Promise<void> {
  if (!isSupported()) {
    return;
  }

  try {
    await navigator.serviceWorker.register(`${base}/sw.js`);
  } catch {
    return;
  }
}

async function pushSubscription(): Promise<PushSubscription> {
  const registration = await navigator.serviceWorker.ready;
  const existing = await existingSubscription();

  return (
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeKey(applicationServerKey())
    }))
  );
}

async function send(path: string, body: unknown): Promise<boolean> {
  const response = await fetch(`${endpoint()}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  return response.ok;
}

/** What the Worker keeps for this reader, or null when it could not be asked. */
async function readPreferences(
  subscription: PushSubscription
): Promise<NotificationPreferences | null> {
  try {
    // The Worker answers for an endpoint it has never seen with the defaults. Read before
    // the subscription is recovered, those replaced the reader's own choices.
    if (await replacedRecord(subscription)) {
      await subscribedCities();

      if (await replacedRecord(subscription)) {
        return null;
      }
    }

    const query = encodeURIComponent(subscription.endpoint);
    const response = await fetch(`${endpoint()}/push/preferences?endpoint=${query}`);

    if (!response.ok) {
      return null;
    }

    const preferences = normalisePreferences(await response.json());

    await remember({ preferences });
    return preferences;
  } catch {
    return null;
  }
}

export async function loadPreferences(): Promise<NotificationPreferences> {
  if (!isSupported() || !isConfigured()) {
    return DEFAULT_PREFERENCES;
  }

  const subscription = await existingSubscription();

  if (!subscription) {
    return DEFAULT_PREFERENCES;
  }

  return (
    (await readPreferences(subscription)) ??
    (await readPushRecord())?.preferences ??
    DEFAULT_PREFERENCES
  );
}

export async function savePreferences(preferences: NotificationPreferences): Promise<SaveOutcome> {
  if (!isSupported() || !isConfigured()) {
    return SaveOutcome.NotSubscribed;
  }

  try {
    const subscription = await existingSubscription();

    if (!subscription) {
      return SaveOutcome.NotSubscribed;
    }

    // Copied field by field: what a page passes in may be reactive state, which IndexedDB
    // cannot store.
    const plain: NotificationPreferences = {
      locale: preferences.locale,
      electricity: preferences.electricity,
      water: preferences.water,
      grouped: preferences.grouped
    };

    if (!(await send('/push/preferences', { endpoint: subscription.endpoint, ...plain }))) {
      return SaveOutcome.Failed;
    }

    await remember({ preferences: plain });
    return SaveOutcome.Saved;
  } catch {
    return SaveOutcome.Failed;
  }
}

export async function updateLocale(locale: string): Promise<SaveOutcome> {
  const subscription =
    isSupported() && isConfigured() ? await existingSubscription() : null;

  if (!subscription) {
    return SaveOutcome.NotSubscribed;
  }

  const current = await readPreferences(subscription);

  // Saving a language saves the other choices with it. Unable to read them, this used to
  // send the defaults, and a reader who had turned water off was told about water again.
  if (!current) {
    return SaveOutcome.Failed;
  }

  if (current.locale === locale) {
    return SaveOutcome.Saved;
  }

  return savePreferences({ ...current, locale });
}

/**
 * Follows `cityId` and has notifications written in `locale`.
 *
 * The Worker keeps the language with the reader's preferences, which start out in Latin
 * Serbian; a reader who subscribed from the English or Cyrillic site went on getting Latin
 * cards. The language is saved straight after the subscription. If that fails the whole
 * attempt reports failure: subscribing is safe to repeat, and a reader who is told it
 * worked has no reason to try again.
 */
export async function subscribeToCity(cityId: string, locale: string): Promise<PushState> {
  if (!isSupported()) {
    return PushState.Unsupported;
  }

  if (!isConfigured()) {
    return PushState.NotConfigured;
  }

  const permission = await Notification.requestPermission();

  if (permission !== 'granted') {
    return PushState.Blocked;
  }

  try {
    const existing = await existingSubscription();
    const known = await subscribedCities();

    // Sending the one new city now would replace the ones still waiting to be recovered.
    if (existing && (await replacedRecord(existing))) {
      return PushState.Failed;
    }

    const subscription = await pushSubscription();
    const cities = [...new Set([...known, cityId])];
    const accepted = await send('/push/subscribe', { subscription, cities });

    if (!accepted) {
      return PushState.Failed;
    }

    writeSubscribedCities(cities);
    await remember({ endpoint: subscription.endpoint, cities });

    if ((await updateLocale(locale)) !== SaveOutcome.Saved) {
      return PushState.Failed;
    }

    return PushState.Subscribed;
  } catch {
    return PushState.Failed;
  }
}

/**
 * Stops following `cityId`. Answers Failed when the Worker did not take the change, so the
 * page can say so rather than showing a city as dropped that will go on notifying.
 */
export async function unsubscribeFromCity(cityId: string): Promise<PushState> {
  if (!isSupported() || !isConfigured()) {
    return PushState.Failed;
  }

  try {
    const subscription = await existingSubscription();

    // No subscription means nothing is followed, which is what was asked for. Creating one
    // here only to send it an empty list would prompt for nothing.
    if (!subscription) {
      writeSubscribedCities([]);
      return PushState.Idle;
    }

    const known = await subscribedCities();

    if (await replacedRecord(subscription)) {
      return PushState.Failed;
    }

    const cities = known.filter((entry) => entry !== cityId);

    if (!(await send('/push/subscribe', { subscription, cities }))) {
      return PushState.Failed;
    }

    writeSubscribedCities(cities);
    await remember({ endpoint: subscription.endpoint, cities });
  } catch {
    return PushState.Failed;
  }

  return PushState.Idle;
}
