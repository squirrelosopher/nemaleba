import { readFile } from 'node:fs/promises';
import webpush from 'web-push';
import type { CityDataset } from '../src/lib/domain/city';
import type { Outage } from '../src/lib/domain/outage';
import { Utility } from '../src/lib/domain/utility';
import { MESSAGES, type MessageKey } from '../src/lib/i18n/messages';
import { toLatin } from '../src/lib/text/serbianScript';
import { formatTimeWindow, type Say } from '../src/lib/time/timeWindow';
import { municipalitiesOf } from './registry/cityRollup';
import {
  Delivery,
  DeliveryLedger,
  endpointKey,
  failureOf,
  RETAINED_DAYS_AFTER_OUTAGE,
  settles
} from './notify/deliveryLedger';
import {
  createDirectory,
  type Subscriber,
  type SubscriberDirectory
} from './notify/SubscriberDirectory';
import { isoDate } from './time/serbianDate';

// Links are relative to the service worker's scope, with no origin and no leading slash.
// The same run reaches readers of nemaleba.rs and of the github.io project site, which
// serves everything under /nemaleba/; an absolute link was right for one and opened the
// wrong page on the other. The service worker resolves it against its own scope.
const NOTIFICATIONS_PATH = 'obavestenja/';
// Names the outage the notification is about, so the city page can point at its row.
// Every entry in the notifications list carries it, and so does a card about a single
// outage. Only a card covering several drops it, having no one row to choose.
const HIGHLIGHT_PARAM = 'outage';
// Opens the city's electricity or water panel, for the cards that do drop it.
const UTILITY_PARAM = 'utility';
const NOTIFIED_HORIZON_DAYS = 1;
const DIGEST_LOCATIONS = 3;
const DELIVERY_BATCH = 20;
// A city id names a file under static/data/cities, and the Worker stores whatever a
// browser sends it. Anything but a slug -- "../registry" -- read another file, threw, and
// stopped every notification and the dataset commit with it, run after run.
const CITY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Push services refuse a payload over 4 KB of plaintext, and a Belgrade card listing every
// street came to 17 KB: it was rejected, yet recorded as delivered because some smaller
// card reached someone else. The budget leaves room for encryption padding.
const MAX_PAYLOAD_BYTES = 3_500;
const MAX_DESCRIPTION_LENGTH = 160;
// Each push is a request to a server someone else chose. Without a limit one that never
// answers held the run, and the refresh queue behind it, for the job's six hours.
const DELIVERY_TIMEOUT_MS = 10_000;
// Outages are about today and tomorrow. A phone that was off for longer should not be
// told about yesterday's water when it comes back.
const DELIVERY_TTL_SECONDS = 12 * 60 * 60;

const TITLE_KEYS: Record<Utility, MessageKey> = {
  [Utility.Electricity]: 'pushElectricity',
  [Utility.Water]: 'pushWater'
};

const ENGLISH = 'en';
const CYRILLIC = 'sr-cyrl';

function inScript(text: string, locale: string): string {
  return locale === CYRILLIC ? text : toLatin(text);
}

function wordsIn(locale: string): Say {
  return (key, values) => say(key, locale, values);
}

function say(key: MessageKey, locale: string, values?: Record<string, string>): string {
  const message = MESSAGES[key];
  const text = locale === ENGLISH ? message.en : inScript(message.sr, locale);

  return values
    ? text.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match)
    : text;
}

interface Pending {
  cityId: string;
  cityNameCyrillic: string;
  outage: Outage;
}

// A city that rolls others up is the wider of the two pages one outage lands on. Which
// of the two a name is cannot be read off the outage: its areaLabel is often a
// settlement rather than a municipality, so comparing names would be a coin toss.
function rollsUpOthers(cityNameCyrillic: string): boolean {
  return municipalitiesOf(cityNameCyrillic).length > 0;
}

// Two subscriptions can cover the same outage: the municipality it happened in and the
// city above it. That is one thing to be told about, and the page worth opening is the
// municipality's, so it wins. The city above only stands in when nothing narrower is
// subscribed, which is what a reader following only Beograd should still get.
function onePerOutage(items: Pending[]): Pending[] {
  const chosen = new Map<string, Pending>();

  for (const item of items) {
    const held = chosen.get(item.outage.id);
    const narrower = held && rollsUpOthers(held.cityNameCyrillic) && !rollsUpOthers(item.cityNameCyrillic);

    if (!held || narrower) {
      chosen.set(item.outage.id, item);
    }
  }

  return [...chosen.values()];
}

interface Card {
  payload: string;
  outageIds: string[];
}

function idsOf(items: Pending[]): string[] {
  return items.map((item) => item.outage.id);
}

// One entry per outage, each pointing at its own row. These are what the notifications
// list renders and links, whichever shape the card itself took.
function entriesOf(items: Pending[], locale: string) {
  return items.map((item) => ({
    cityId: item.cityId,
    outageId: item.outage.id,
    date: item.outage.date,
    title: say(TITLE_KEYS[item.outage.utility], locale),
    body: inScript(describe(item.outage, wordsIn(locale)), locale),
    url: `${item.cityId}/?${HIGHLIGHT_PARAM}=${item.outage.id}`
  }));
}

// Everything in one card, for a reader who asked for that. It opens the list, which is
// the one page that holds all of it however many cities the run touched.
function digestFor(items: Pending[], locale: string, today: string): Card {
  const names = [...new Set(items.map((item) => inScript(item.cityNameCyrillic, locale)))];
  const shown = names.slice(0, DIGEST_LOCATIONS);
  const locations = shown.join(', ') + (names.length > shown.length ? '…' : '');

  return {
    payload: withinBudget(
      (entries) =>
        JSON.stringify({
          title: say('pushDigestTitle', locale),
          body: say('pushDigestBody', locale, { locations }),
          tag: `nemaleba-digest-${today}`,
          url: NOTIFICATIONS_PATH,
          entries
        }),
      items,
      locale
    ),
    outageIds: idsOf(items)
  };
}

function byCity(items: Pending[]): Pending[][] {
  const buckets = new Map<string, Pending[]>();

  for (const item of items) {
    const held = buckets.get(item.cityId) ?? [];
    held.push(item);
    buckets.set(item.cityId, held);
  }

  return [...buckets.values()];
}

/**
 * How many cards a subscriber's run turns into, and where each of them opens.
 *
 * Grouped: one card, and it opens the notifications list. Always — a reader who asked
 * for one card asked for one place to read them, and having it open a city on the runs
 * that happen to cover only one would make where it lands depend on the weather.
 *
 * Ungrouped, which is the default: one card per city. A city with one outage opens that
 * outage's row, since there is no ambiguity about which row it means. A city with
 * several opens the city, because none of the rows is the one the card is about.
 */
function cardsFor(items: Pending[], locale: string, today: string, grouped: boolean): Card[] {
  if (grouped) {
    return [digestFor(items, locale, today)];
  }

  return byCity(items).map((forCity) => oneCity(forCity, locale, today));
}

function oneCity(items: Pending[], locale: string, today: string): Card {
  const [first] = items;

  return items.length === 1
    ? payloadFor(first.cityId, first.outage, locale, today)
    : cityDigestFor(items, locale, today);
}

function loadEnvironment(): void {
  try {
    process.loadEnvFile('.env');
  } catch {
    return;
  }
}

async function readDataset(cityId: string): Promise<CityDataset | null> {
  if (!CITY_ID.test(cityId)) {
    console.warn(`  ignoring subscriptions to a city id that is not a slug: ${JSON.stringify(cityId)}`);
    return null;
  }

  try {
    const dataset = JSON.parse(
      await readFile(`static/data/cities/${cityId}.json`, 'utf-8')
    ) as CityDataset;

    return Array.isArray(dataset.outages) ? dataset : null;
  } catch {
    return null;
  }
}

function shorten(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`;
}

function describe(outage: Outage, words: Say): string {
  const when = outage.time ? `${formatTimeWindow(outage.time, words)} · ` : '';
  const where = outage.streets.length > 0 ? outage.streets.join(', ') : outage.areaLabel;

  return shorten(`${when}${where}`, MAX_DESCRIPTION_LENGTH);
}

function byteLength(payload: string): number {
  return Buffer.byteLength(payload, 'utf-8');
}

// A card listing several outages keeps as many entries as fit the push budget. The card
// opens the page that holds all of them, so the ones left off are a click away rather than
// lost, where a card over the limit is refused outright.
function withinBudget(build: (entries: ReturnType<typeof entriesOf>) => string, items: Pending[], locale: string): string {
  let entries = entriesOf(items, locale);
  let payload = build(entries);

  while (byteLength(payload) > MAX_PAYLOAD_BYTES && entries.length > 0) {
    entries = entries.slice(0, -1);
    payload = build(entries);
  }

  return payload;
}

/**
  * Where a card covering several outages opens: the city, since none of the rows is the
  * one it is about. Landing on one of five, with the other four reachable only by
  * scrolling back out of it, reads as the wrong promise.
  *
  * The panel is chosen when everything the card covers is electricity or is water. A
  * card covering both leaves the choice to the page.
  */
function cityUrl(cityId: string, outages: Outage[]): string {
  const utilities = new Set(outages.map((outage) => outage.utility));
  const [only] = utilities.size === 1 ? [...utilities] : [null];

  return only
    ? `${cityId}/?${UTILITY_PARAM}=${only}`
    : `${cityId}/`;
}

/**
  * One outage: the card names it, so it opens it. There is one row to arrive at and no
  * ambiguity about which — the reason a card opens the city at all is that several rows
  * have no single one to choose, and that does not apply here.
  *
  * The url is also what the notifications list shows for this card, since a payload
  * carrying no `entries` is remembered as itself. Pointing it anywhere but the row cost
  * the list its own link to that row.
  *
  * No `utility` alongside it: the page reads the panel off the outage it highlights.
  *
  * Tagged by city and day, so a later hour replaces this card rather than stacking a
  * second one beside it.
  */
function payloadFor(cityId: string, outage: Outage, locale: string, today: string): Card {
  return {
    payload: JSON.stringify({
      title: say(TITLE_KEYS[outage.utility], locale),
      body: inScript(describe(outage, wordsIn(locale)), locale),
      tag: `nemaleba-${cityId}-${today}`,
      url: `${cityId}/?${HIGHLIGHT_PARAM}=${outage.id}`,
      cityId,
      outageId: outage.id,
      date: outage.date
    }),
    outageIds: [outage.id]
  };
}

// Several outages in one city: the city is the whole message, and the card opens it.
// What each of them is stays in `entries`, which is what the notifications list shows.
function cityDigestFor(items: Pending[], locale: string, today: string): Card {
  const { cityId, cityNameCyrillic } = items[0];

  return {
    payload: withinBudget(
      (entries) =>
        JSON.stringify({
          title: say('pushDigestTitle', locale),
          body: inScript(cityNameCyrillic, locale),
          tag: `nemaleba-${cityId}-${today}`,
          url: cityUrl(cityId, items.map((item) => item.outage)),
          entries
        }),
      items,
      locale
    ),
    outageIds: idsOf(items)
  };
}

async function forget(directory: SubscriberDirectory, endpoint: string): Promise<void> {
  try {
    await directory.forget(endpoint);
  } catch {
    console.warn('  could not drop a dead subscription');
  }
}

async function deliver(subscriber: Subscriber, payload: string): Promise<Delivery> {
  try {
    await webpush.sendNotification(subscriber as webpush.PushSubscription, payload, {
      timeout: DELIVERY_TIMEOUT_MS,
      TTL: DELIVERY_TTL_SECONDS
    });
    return Delivery.Sent;
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    const outcome = failureOf(status);

    if (outcome !== Delivery.Gone) {
      console.warn(`  delivery ${outcome} (${status ?? 'no response'})`);
    }

    return outcome;
  }
}

function wants(subscriber: Subscriber, utility: Utility): boolean {
  return utility === Utility.Electricity
    ? subscriber.preferences.electricity
    : subscriber.preferences.water;
}

async function run(): Promise<void> {
  loadEnvironment();

  const publicKey = process.env.PUBLIC_VAPID_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;

  if (!publicKey || !privateKey) {
    console.log('VAPID keys missing — skipping notifications');
    return;
  }

  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT ?? 'mailto:kontakt@nemaleba.rs',
    publicKey,
    privateKey
  );

  const directory = createDirectory();
  const ledger = await DeliveryLedger.read();
  const horizon = isoDate(NOTIFIED_HORIZON_DAYS);
  const today = isoDate(0);
  const forgotten = new Set<string>();
  let sent = 0;
  let retrying = 0;

  const queued = new Map<string, { subscriber: Subscriber; reader: string; items: Pending[] }>();

  for (const cityId of await directory.subscribedCities()) {
    const dataset = await readDataset(cityId);

    if (!dataset) {
      continue;
    }

    const upcoming = dataset.outages.filter(
      (outage) => outage.date >= today && outage.date <= horizon
    );

    upcoming.forEach((outage) => ledger.date(outage.id, outage.date));

    if (upcoming.length === 0) {
      continue;
    }

    for (const subscriber of await directory.subscribersOf(cityId)) {
      const reader = endpointKey(subscriber.endpoint);
      // Asked per reader: one whose card failed last run is still owed it, however many
      // others got theirs.
      const wanted = upcoming.filter(
        (outage) => wants(subscriber, outage.utility) && !ledger.wasDelivered(outage.id, reader)
      );

      if (wanted.length === 0) {
        continue;
      }

      const bucket = queued.get(subscriber.endpoint) ?? { subscriber, reader, items: [] };

      bucket.items.push(
        ...wanted.map((outage) => ({
          cityId,
          cityNameCyrillic: dataset.city.nameCyrillic,
          outage
        }))
      );

      queued.set(subscriber.endpoint, bucket);
    }
  }

  // Each push is an independent request to someone else's server, so sending them one
  // after another makes the run take as long as the slowest subscriber times the number
  // of them. Batches keep that bounded without opening a socket per subscriber.
  const recipients = [...queued.values()];

  try {
    for (let index = 0; index < recipients.length; index += DELIVERY_BATCH) {
      const batch = recipients.slice(index, index + DELIVERY_BATCH);

      const results = await Promise.all(
        batch.map(async ({ subscriber, reader, items }) => {
          const { locale, grouped } = subscriber.preferences;
          const chosen = onePerOutage(items);
          const dates = new Map(chosen.map((item) => [item.outage.id, item.outage.date]));
          const cards = cardsFor(chosen, locale, today, grouped);

          // A subscriber's own cards go one after another: they are the same push service
          // and, ungrouped, one per city they follow.
          const outcomes: Delivery[] = [];

          for (const card of cards) {
            const outcome = await deliver(subscriber, card.payload);
            outcomes.push(outcome);

            // Recorded as each card settles rather than once the reader is done, so an
            // error later in the run still leaves what did go out in the ledger.
            if (settles(outcome)) {
              card.outageIds.forEach((id) => ledger.record(id, dates.get(id) ?? today, reader));
            }

            // One gone answer covers the rest: the subscription no longer exists.
            if (outcome === Delivery.Gone) {
              break;
            }
          }

          return { subscriber, outcomes };
        })
      );

      for (const { subscriber, outcomes } of results) {
        sent += outcomes.filter((outcome) => outcome === Delivery.Sent).length;
        retrying += outcomes.filter((outcome) => outcome === Delivery.Retry).length;

        if (outcomes.includes(Delivery.Gone)) {
          forgotten.add(subscriber.endpoint);
          await forget(directory, subscriber.endpoint);
        }
      }
    }
  } finally {
    // Every dataset has been read by now, so a carried-over entry still without a date
    // belongs to an outage that has passed.
    await ledger.prune(isoDate(-RETAINED_DAYS_AFTER_OUTAGE), { undated: true }).write();
  }

  console.log(
    `sent ${sent} notifications, ${retrying} left for the next run, dropped ${forgotten.size} dead subscriptions`
  );
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
