import { readFile } from 'node:fs/promises';
import webpush from 'web-push';
import type { CityDataset } from '../src/lib/domain/city';
import { Utility } from '../src/lib/domain/utility';
import { cardsFor, onePerOutage, type Pending } from './notify/cards';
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

const NOTIFIED_HORIZON_DAYS = 1;
const DELIVERY_BATCH = 20;
// A city id names a file under static/data/cities, and the Worker stores whatever a
// browser sends it. Anything but a slug -- "../registry" -- read another file, threw, and
// stopped every notification and the dataset commit with it, run after run.
const CITY_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Each push is a request to a server someone else chose. Without a limit one that never
// answers held the run, and the refresh queue behind it, for the job's six hours.
const DELIVERY_TIMEOUT_MS = 10_000;
// Outages are about today and tomorrow. A phone that was off for longer should not be
// told about yesterday's water when it comes back.
const DELIVERY_TTL_SECONDS = 12 * 60 * 60;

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
    await ledger.prune(isoDate(-RETAINED_DAYS_AFTER_OUTAGE)).write();
  }

  console.log(
    `sent ${sent} notifications, ${retrying} left for the next run, dropped ${forgotten.size} dead subscriptions`
  );
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
