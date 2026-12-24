import type { Outage } from '../../src/lib/domain/outage';
import { Utility } from '../../src/lib/domain/utility';
import { MESSAGES, type MessageKey } from '../../src/lib/i18n/messages';
import { toLatin } from '../../src/lib/text/serbianScript';
import { formatTimeWindow, type Say } from '../../src/lib/time/timeWindow';
import { municipalitiesOf } from '../registry/cityRollup';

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
const DIGEST_LOCATIONS = 3;
// Push services refuse a payload over 4 KB of plaintext, and a Belgrade card listing every
// street came to 17 KB: it was rejected, yet recorded as delivered because some smaller
// card reached someone else. The budget leaves room for encryption padding.
export const MAX_PAYLOAD_BYTES = 3_500;
const MAX_DESCRIPTION_LENGTH = 160;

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

/** An outage somebody is still to be told about, and the page it was found on. */
export interface Pending {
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
export function onePerOutage(items: Pending[]): Pending[] {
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

export interface Card {
  payload: string;
  outageIds: string[];
}

function idsOf(items: Pending[]): string[] {
  return items.map((item) => item.outage.id);
}

// One entry per outage, each pointing at its own row. These are what the notifications
// list renders and links, whichever shape the card itself took.
function entriesOf(items: Pending[], locale: string, bodyLength = MAX_DESCRIPTION_LENGTH) {
  return items.map((item) => ({
    cityId: item.cityId,
    outageId: item.outage.id,
    date: item.outage.date,
    title: say(TITLE_KEYS[item.outage.utility], locale),
    body: shorten(inScript(describe(item.outage, wordsIn(locale)), locale), bodyLength),
    url: `${item.cityId}/?${HIGHLIGHT_PARAM}=${item.outage.id}`
  }));
}

// Everything in one card, for a reader who asked for that. It opens the list, and the list
// holds only what the card brought: an outage that did not fit is not on it. So only what
// fitted counts as delivered, and the rest goes out with the next run.
function digestFor(items: Pending[], locale: string, today: string): Card {
  const names = [...new Set(items.map((item) => inScript(item.cityNameCyrillic, locale)))];
  const shown = names.slice(0, DIGEST_LOCATIONS);
  const locations = shown.join(', ') + (names.length > shown.length ? '…' : '');

  const { payload, kept } = withinBudget(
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
  );

  return { payload, outageIds: idsOf(kept) };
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
export function cardsFor(items: Pending[], locale: string, today: string, grouped: boolean): Card[] {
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

// How much of each outage a card listing several of them says, tried in turn until the
// card fits. On a heavy day in Belgrade that is a line each rather than a list cut short.
const ENTRY_BODY_LENGTHS = [MAX_DESCRIPTION_LENGTH, 70, 30];

function withinBudget(
  build: (entries: ReturnType<typeof entriesOf>) => string,
  items: Pending[],
  locale: string
): { payload: string; kept: Pending[] } {
  for (const length of ENTRY_BODY_LENGTHS) {
    const payload = build(entriesOf(items, locale, length));

    if (byteLength(payload) <= MAX_PAYLOAD_BYTES) {
      return { payload, kept: items };
    }
  }

  const shortest = entriesOf(items, locale, ENTRY_BODY_LENGTHS.at(-1));
  let count = items.length;

  while (count > 0 && byteLength(build(shortest.slice(0, count))) > MAX_PAYLOAD_BYTES) {
    count -= 1;
  }

  return { payload: build(shortest.slice(0, count)), kept: items.slice(0, count) };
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
// What each of them is stays in `entries`, which is what the notifications list shows. All
// of them count as delivered, fitted or not, since the page the card opens has every one.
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
    ).payload,
    outageIds: idsOf(items)
  };
}
