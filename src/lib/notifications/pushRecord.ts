import type { NotificationPreferences } from './preferences';

/**
 * What the service worker needs to subscribe this browser again on its own.
 *
 * A push service may replace a subscription at any time, and tells only the service
 * worker, through `pushsubscriptionchange`, often with no page open. The worker cannot
 * read localStorage or the build's environment, so the page keeps this copy in IndexedDB
 * where both can reach it. `static/sw.js` reads the same database by the same names.
 */
export interface PushRecord {
  /** The Worker's origin, which the static service worker has no other way to learn. */
  api: string;
  /** The VAPID public key, base64url, for when the old subscription does not carry it. */
  applicationServerKey: string;
  /** The endpoint the Worker knows this browser by. */
  endpoint: string | null;
  cities: string[];
  preferences: NotificationPreferences | null;
}

const DB_NAME = 'nemaleba-push';
const DB_VERSION = 1;
const STORE = 'state';
const KEY = 'current';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readPushRecord(): Promise<PushRecord | null> {
  if (typeof indexedDB === 'undefined') {
    return null;
  }

  try {
    const db = await openDatabase();

    const record = await new Promise<PushRecord | null>((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);

      request.onsuccess = () => resolve((request.result as PushRecord | undefined) ?? null);
      request.onerror = () => reject(request.error);
    });

    db.close();
    return record;
  } catch {
    return null;
  }
}

/**
 * Merges `changes` into the stored record. Losing a write costs only the service worker's
 * chance to recover a replaced subscription by itself, so a failure is not the reader's
 * problem and is not reported.
 */
export async function writePushRecord(
  base: Pick<PushRecord, 'api' | 'applicationServerKey'>,
  changes: Partial<PushRecord>
): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return;
  }

  try {
    const held = await readPushRecord();
    const next: PushRecord = {
      endpoint: null,
      cities: [],
      preferences: null,
      ...held,
      ...base,
      ...changes
    };
    const db = await openDatabase();

    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');

      transaction.objectStore(STORE).put(next, KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });

    db.close();
  } catch {
    return;
  }
}
