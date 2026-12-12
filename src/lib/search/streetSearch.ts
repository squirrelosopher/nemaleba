import { toSlug } from '$lib/text/serbianScript';

// Every street in the country is 2.5 MB, so the index is split on the first letter of the
// slug and a shard is fetched the moment a reader's first keystroke names it. The slug
// folds both scripts onto the same letters, so "beogradska" and "Београдска" ask for the
// same file -- the city search already leans on that. A street is also filed under the
// first letter of each later word, so "Mišića" reaches Vojvode Mišića.
const SHARD_DIRECTORY = 'data/streets';
const MIN_QUERY_LENGTH = 3;
const DEFAULT_LIMIT = 6;

const EXACT = 0;
const PREFIX = 1;
const WORD_PREFIX = 2;
const CONTAINS = 3;
const NO_MATCH = 99;

// Between a street and the place it is in: "Njegoševa, Zemun".
const CITY_SEPARATOR = ',';
const SLUG_WORD_SEPARATOR = '-';
const HTTP_NOT_FOUND = 404;

export interface StreetHit {
  name: string;
  cityId: string;
}

export interface StreetSearchOptions {
  limit?: number;
  // The city page the reader is on. Its streets come first among equally good matches,
  // since a common name is found in dozens of places and only so many fit in the list.
  nearCityId?: string | null;
}

type Shard = Array<[name: string, cityId: string]>;

const loaded = new Map<string, Promise<Shard>>();

function shardFor(query: string): string {
  return query.slice(0, 1);
}

function fetchShard(fetcher: typeof fetch, base: string, shard: string): Promise<Shard> {
  const url = `${base}/${SHARD_DIRECTORY}/${shard}.json`;
  const pending = loaded.get(url);

  if (pending) {
    return pending;
  }

  // A missing shard is a letter no street begins with, not a failure worth showing. Anything
  // else -- a dropped connection on a phone, a 5xx -- is not an answer about the street, and
  // remembering it as an empty shard told the reader for the rest of the session that a
  // street they could see on the corner did not exist. A failure is forgotten so the next
  // keystroke asks again.
  const request = fetcher(url).then((response) => {
    if (response.ok) {
      return response.json() as Promise<Shard>;
    }

    if (response.status === HTTP_NOT_FOUND) {
      return [];
    }

    throw new Error(`street index unavailable (${response.status}) for ${shard}`);
  });

  loaded.set(url, request);
  request.catch(() => loaded.delete(url));

  return request;
}

function rank(slug: string, query: string): number {
  if (slug === query) {
    return EXACT;
  }

  if (slug.startsWith(query)) {
    return PREFIX;
  }

  if (slug.includes(`${SLUG_WORD_SEPARATOR}${query}`)) {
    return WORD_PREFIX;
  }

  return slug.includes(query) ? CONTAINS : NO_MATCH;
}

// "Njegoševa, Zemun" is a street and the start of a place; without a comma it is a
// street alone.
function splitQuery(query: string): { street: string; city: string } {
  const at = query.indexOf(CITY_SEPARATOR);

  if (at < 0) {
    return { street: toSlug(query), city: '' };
  }

  return { street: toSlug(query.slice(0, at)), city: toSlug(query.slice(at + 1)) };
}

export async function searchStreets(
  fetcher: typeof fetch,
  base: string,
  query: string,
  { limit = DEFAULT_LIMIT, nearCityId = null }: StreetSearchOptions = {}
): Promise<StreetHit[]> {
  const { street: slug, city } = splitQuery(query);

  // Two letters match thousands of streets and none of them usefully. The city search has
  // no such floor because a city name can be short and there are only a hundred of them.
  if (slug.length < MIN_QUERY_LENGTH) {
    return [];
  }

  let shard: Shard;

  try {
    shard = await fetchShard(fetcher, base, shardFor(slug));
  } catch {
    // The box still offers the cities it matched; the streets arrive on the next keystroke.
    return [];
  }

  const distance = (cityId: string) => (cityId === nearCityId ? 0 : 1);

  return shard
    .filter((entry) => entry[1].startsWith(city))
    .map((entry) => ({ entry, score: rank(toSlug(entry[0]), slug) }))
    .filter(({ score }) => score !== NO_MATCH)
    // A street name is rarely unique -- Београдска is in dozens of municipalities -- so
    // the city is the tie-break rather than shard order, which is an accident of how the
    // register happened to be walked. The reader's own city goes first among equals.
    .sort(
      (left, right) =>
        left.score - right.score ||
        distance(left.entry[1]) - distance(right.entry[1]) ||
        left.entry[0].localeCompare(right.entry[0], 'sr') ||
        left.entry[1].localeCompare(right.entry[1])
    )
    .slice(0, limit)
    .map(({ entry }) => ({ name: entry[0], cityId: entry[1] }));
}

// A street URL carries the slug, which cannot be spelled back into a name: it is folded,
// undiacriticked and Latin. The shard the search already fetched holds the written form,
// so the page asks it rather than guessing. A shard that could not be fetched throws rather
// than answering null, since null is what turns into "no such street".
export async function streetNamed(
  fetcher: typeof fetch,
  base: string,
  cityId: string,
  slug: string
): Promise<string | null> {
  const shard = await fetchShard(fetcher, base, shardFor(slug));
  const found = shard.find((entry) => entry[1] === cityId && toSlug(entry[0]) === slug);

  return found ? found[0] : null;
}
