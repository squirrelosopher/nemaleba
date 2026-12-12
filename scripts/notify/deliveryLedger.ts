import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export const LEDGER_PATH = 'static/data/notified.json';
const LEDGER_VERSION = 2;

// The ledger is committed to the repository and published with the site, so it names a
// reader by a hash of their push endpoint rather than the endpoint itself: an endpoint is
// the one thing anybody needs to send that reader a push. Sixteen hex characters are 64
// bits, which leaves a collision between two of a few thousand readers out of reach.
const ENDPOINT_KEY_LENGTH = 16;

// Outages are announced for today and tomorrow. An entry is kept for a day after its
// outage, so a run just after midnight still recognises yesterday's late announcements.
export const RETAINED_DAYS_AFTER_OUTAGE = 1;

/** Who has been told about one outage. */
export interface LedgerEntry {
  /** The outage's own date, which is what decides when the entry can go. */
  date: string | null;
  /** Endpoint keys of the readers whose push service accepted a card carrying it. */
  to: string[];
  /**
   * Carried over from the ledger before it was kept per reader, which only said that an
   * outage had gone out. It counts as delivered to every reader, so moving to this format
   * repeats nothing. Such an entry has no date until a run sees its outage again.
   */
  everyone?: true;
}

type Entries = Record<string, LedgerEntry>;

export function endpointKey(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex').slice(0, ENDPOINT_KEY_LENGTH);
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function entryOf(value: unknown): LedgerEntry | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const raw = value as Partial<Record<keyof LedgerEntry, unknown>>;
  const to = Array.isArray(raw.to) ? raw.to.filter((key) => typeof key === 'string') : [];
  const entry: LedgerEntry = { date: isDate(raw.date) ? raw.date : null, to };

  if (raw.everyone === true) {
    entry.everyone = true;
  }

  return entry;
}

function union(left: LedgerEntry, right: LedgerEntry): LedgerEntry {
  const merged: LedgerEntry = {
    date: left.date ?? right.date,
    to: [...new Set([...left.to, ...right.to])].sort()
  };

  if (left.everyone || right.everyone) {
    merged.everyone = true;
  }

  return merged;
}

/**
 * Which reader has been told about which outage. A reader is the unit of delivery: one
 * whose push service refused a card is still owed it when another reader's took theirs.
 */
export class DeliveryLedger {
  private constructor(private readonly entries: Entries) {}

  static empty(): DeliveryLedger {
    return new DeliveryLedger({});
  }

  /**
   * Reads either shape the file has had. Anything unreadable is an empty ledger, which
   * costs a repeated card rather than a run that announces nothing at all.
   */
  static parse(value: unknown): DeliveryLedger {
    const entries: Entries = {};

    if (Array.isArray(value)) {
      for (const id of value) {
        if (typeof id === 'string') {
          entries[id] = { date: null, to: [], everyone: true };
        }
      }

      return new DeliveryLedger(entries);
    }

    const outages = (value as { outages?: unknown } | null)?.outages;

    if (!outages || typeof outages !== 'object') {
      return DeliveryLedger.empty();
    }

    for (const [id, raw] of Object.entries(outages)) {
      const entry = entryOf(raw);

      if (entry) {
        entries[id] = entry;
      }
    }

    return new DeliveryLedger(entries);
  }

  static async read(path: string = LEDGER_PATH): Promise<DeliveryLedger> {
    try {
      return DeliveryLedger.parse(JSON.parse(await readFile(path, 'utf-8')));
    } catch {
      return DeliveryLedger.empty();
    }
  }

  get size(): number {
    return Object.keys(this.entries).length;
  }

  wasDelivered(outageId: string, reader: string): boolean {
    const entry = this.entries[outageId];

    if (!entry) {
      return false;
    }

    return entry.everyone === true || entry.to.includes(reader);
  }

  record(outageId: string, date: string, reader: string): void {
    const held = this.entries[outageId] ?? { date, to: [] };

    this.entries[outageId] = union(held, { date, to: [reader] });
  }

  /**
   * Gives a carried-over entry the date of its outage, once a run sees it in a dataset,
   * so that it can be pruned like any other.
   */
  date(outageId: string, date: string): void {
    const entry = this.entries[outageId];

    if (entry && entry.date === null) {
      entry.date = date;
    }
  }

  /** A union per outage: nobody told on either side is forgotten by the other. */
  merge(other: DeliveryLedger): DeliveryLedger {
    const merged: Entries = { ...this.entries };

    for (const [id, entry] of Object.entries(other.entries)) {
      merged[id] = merged[id] ? union(merged[id], entry) : entry;
    }

    return new DeliveryLedger(merged);
  }

  /**
   * Drops outages that ended before `cutoff`, since no run announces them again.
   *
   * An undated entry is one carried over from the old ledger whose outage the run did not
   * see, so it is past too. Only `notify` knows that, having read every dataset, so only
   * it passes `undated: true`. The merges around it keep them: one running before `notify`
   * would otherwise drop the very entries that stop it repeating a card.
   */
  prune(cutoff: string, { undated = false }: { undated?: boolean } = {}): DeliveryLedger {
    const kept: Entries = {};

    for (const [id, entry] of Object.entries(this.entries)) {
      const expired = entry.date === null ? undated : entry.date < cutoff;

      if (!expired) {
        kept[id] = entry;
      }
    }

    return new DeliveryLedger(kept);
  }

  toJSON(): { version: number; outages: Entries } {
    const sorted = Object.keys(this.entries).sort();
    const outages: Entries = {};

    for (const id of sorted) {
      outages[id] = this.entries[id];
    }

    return { version: LEDGER_VERSION, outages };
  }

  async write(path: string = LEDGER_PATH): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(this.toJSON())}\n`, 'utf-8');
  }
}

export const Delivery = {
  Sent: 'sent',
  /** The subscription no longer exists. It is dropped from the directory. */
  Gone: 'gone',
  /** Worth another go on the next run: rate limited, the service down, no answer. */
  Retry: 'retry',
  /** Refused for good, the card or the request being wrong. Sending it again is no use. */
  Rejected: 'rejected'
} as const;

export type Delivery = (typeof Delivery)[keyof typeof Delivery];

const GONE_STATUSES = new Set([404, 410]);
const TOO_MANY_REQUESTS = 429;
const REQUEST_TIMEOUT = 408;
const CLIENT_ERROR_MIN = 400;
const SERVER_ERROR_MIN = 500;

/**
 * What a failed push means for the next run. No status at all is a network fault or a
 * timeout, which is the push service's trouble rather than the card's.
 */
export function failureOf(status: number | undefined): Delivery {
  if (status !== undefined && GONE_STATUSES.has(status)) {
    return Delivery.Gone;
  }

  if (
    status === undefined ||
    status === TOO_MANY_REQUESTS ||
    status === REQUEST_TIMEOUT ||
    status >= SERVER_ERROR_MIN ||
    status < CLIENT_ERROR_MIN
  ) {
    return Delivery.Retry;
  }

  return Delivery.Rejected;
}

/**
 * Whether a reader's outcome closes the outages on that card for them.
 *
 * Sent closes them. So does Rejected, though nothing arrived: the same card would be
 * refused again on every run until the outage passed, and a reader who cannot be sent it
 * is better left alone than hammered. Retry leaves them open for the next run. Gone
 * leaves them too, since the subscription is being dropped; if dropping it fails, the
 * next run meets the same 410 and tries again.
 */
export function settles(outcome: Delivery): boolean {
  return outcome === Delivery.Sent || outcome === Delivery.Rejected;
}
