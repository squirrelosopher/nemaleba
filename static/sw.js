const DEFAULT_TITLE = 'nemaleba.rs';
// Resolved against this file rather than the domain root: project Pages serve the whole
// site from a subdirectory, where a leading slash points outside the app.
const ICON = new URL('icon-192.png', self.location).href;
const BADGE = new URL('badge-96.png', self.location).href;
const HOME = new URL('./', self.location).href;
const DB_NAME = 'nemaleba';
const DB_VERSION = 1;
const STORE = 'notifications';
// Kept in step with src/lib/notifications/pushRecord.ts, which writes what is read here.
const PUSH_DB_NAME = 'nemaleba-push';
const PUSH_DB_VERSION = 1;
const PUSH_STORE = 'state';
const PUSH_KEY = 'current';
// A scheme ("https:") or a leading slash marks a link from a sender older than
// scope-relative links.
const ABSOLUTE_LINK = /^(?:[a-z][a-z\d+.-]*:|\/)/i;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  const payload = readPayload(event);

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, {
        body: payload.body,
        tag: payload.tag,
        icon: ICON,
        badge: BADGE,
        // Every card of a city and day shares a tag, so a later one replaces the earlier
        // card. Without this it did so silently, and a new outage never buzzed the phone.
        renotify: true,
        data: { url: payload.url, id: entryId(payload) }
      }),
      rememberAll(payload).then(announce)
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(focusTarget(inScope(event.notification.data?.url)));
});

// The push service replaced the subscription: the old endpoint stops working, and the
// Worker knows the reader by nothing else. Without this the reader went quiet for good.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(resubscribe(event));
});

/**
 * Where a link opens. The sender writes it relative to the app's root ("beograd/?outage=x")
 * because one run reaches readers of nemaleba.rs and of the github.io project site, which
 * serves everything under /nemaleba/. Resolved against this worker's scope, it lands in the
 * same app whichever of the two the reader installed.
 *
 * A link with an origin or a leading slash comes from an older sender. Only its path is
 * kept, put on this origin, which is what was done before.
 */
function inScope(url) {
  try {
    if (!url) {
      return HOME;
    }

    if (ABSOLUTE_LINK.test(url)) {
      const asked = new URL(url, self.location);

      return new URL(asked.pathname + asked.search, self.location.origin).href;
    }

    const resolved = new URL(url, self.registration.scope);

    return resolved.origin === self.location.origin ? resolved.href : HOME;
  } catch {
    return HOME;
  }
}

async function focusTarget(target) {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const existing = clients.find((client) => samePage(client.url, target));

  if (!existing) {
    return self.clients.openWindow(target);
  }

  try {
    const navigated = await existing.navigate(target);
    return (navigated ?? existing).focus();
  } catch {
    return existing.focus();
  }
}

function samePage(clientUrl, target) {
  try {
    const left = new URL(clientUrl);
    const right = new URL(target, left.origin);

    return left.origin === right.origin && left.pathname === right.pathname;
  } catch {
    return false;
  }
}

function entryId(payload) {
  return payload.cityId && payload.outageId
    ? `${payload.cityId}:${payload.outageId}`
    : `${payload.tag}:${Date.now()}`;
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function rememberAll(payload) {
  const entries = Array.isArray(payload.entries) && payload.entries.length > 0
    ? payload.entries.map((entry) => ({ ...entry, url: inScope(entry.url) }))
    : [payload];

  for (const entry of entries) {
    await remember(entry);
  }
}

async function remember(payload) {
  try {
    const db = await openDatabase();

    await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');

      transaction.objectStore(STORE).put({
        id: entryId(payload),
        cityId: payload.cityId ?? null,
        outageId: payload.outageId ?? null,
        date: payload.date ?? null,
        title: payload.title,
        body: payload.body,
        url: payload.url,
        receivedAt: Date.now(),
        read: false
      });

      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });

    db.close();
  } catch {
    return;
  }
}

async function announce() {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

  for (const client of clients) {
    client.postMessage({ type: 'nemaleba:notification' });
  }
}

function readPayload(event) {
  if (!event.data) {
    return { title: DEFAULT_TITLE, body: '', tag: 'nemaleba', url: HOME };
  }

  try {
    const parsed = event.data.json();

    return {
      title: parsed.title ?? DEFAULT_TITLE,
      body: parsed.body ?? '',
      tag: parsed.tag ?? 'nemaleba',
      url: inScope(parsed.url),
      cityId: parsed.cityId ?? null,
      outageId: parsed.outageId ?? null,
      date: parsed.date ?? null,
      entries: Array.isArray(parsed.entries) ? parsed.entries : null
    };
  } catch {
    return { title: DEFAULT_TITLE, body: event.data.text(), tag: 'nemaleba', url: HOME };
  }
}

function openPushDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PUSH_DB_NAME, PUSH_DB_VERSION);

    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(PUSH_STORE)) {
        request.result.createObjectStore(PUSH_STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function pushRecord(update) {
  const db = await openPushDatabase();

  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(PUSH_STORE, update ? 'readwrite' : 'readonly');
      const store = transaction.objectStore(PUSH_STORE);
      const request = store.get(PUSH_KEY);

      request.onsuccess = () => {
        const record = request.result ?? null;

        if (update && record) {
          store.put({ ...record, ...update }, PUSH_KEY);
        }

        resolve(record);
      };

      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

function decodeKey(base64) {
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

async function post(api, path, body) {
  const response = await fetch(`${api}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(`${path} answered ${response.status}`);
  }
}

/**
 * Subscribes again with the same VAPID key and hands the Worker the new subscription with
 * the cities and preferences the old one had. The record comes from the page; a browser
 * that subscribed before the page kept one has nothing to go on and is left as it was.
 *
 * The old endpoint is then emptied so the Worker drops its row, which notify would
 * otherwise do only after the push service answered 410. If this fails half-way the page
 * finishes the job on its next visit (pushClient's `recovered`).
 */
async function resubscribe(event) {
  const record = await pushRecord();

  if (!record?.api || record.cities.length === 0) {
    return;
  }

  const previous = event.oldSubscription ?? null;
  const key = previous?.options?.applicationServerKey ?? decodeKey(record.applicationServerKey);
  const renewed =
    event.newSubscription ??
    (await self.registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key
    }));

  await post(record.api, '/push/subscribe', {
    subscription: renewed.toJSON(),
    cities: record.cities
  });

  if (record.preferences) {
    await post(record.api, '/push/preferences', {
      endpoint: renewed.endpoint,
      ...record.preferences
    });
  }

  await pushRecord({ endpoint: renewed.endpoint });

  if (previous && previous.endpoint !== renewed.endpoint) {
    try {
      await post(record.api, '/push/subscribe', { subscription: previous.toJSON(), cities: [] });
    } catch {
      return;
    }
  }
}
