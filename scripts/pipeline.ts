import { readFile } from 'node:fs/promises';
import {
  DAY_COUNT_INDEX,
  type AffectedCity,
  type DailySummary,
  type DayCounts,
  type Registry
} from '../src/lib/domain/city';
import type { RawOutage } from '../src/lib/domain/outage';
import { Utility } from '../src/lib/domain/utility';
import { toSlug } from '../src/lib/text/serbianScript';
import { CityRegistry } from './registry/cityRegistry';
import {
  findRegressions,
  isOverridden,
  readSourceHealth,
  record,
  writeSourceHealth,
  type SourceHealth
} from './registry/sourceHealth';
import { canonicalMunicipality, parentCity } from './registry/cityRollup';
import {
  describeCoverage,
  readCoverage,
  tally,
  writeCoverage,
  type Coverage
} from './registry/addressCoverage';
import { mergeHistory, totalsOn } from './registry/dailyHistory';
import { gapsFor, type UnreadSource } from './registry/sourceGaps';
import { normaliseWindow } from './parsing/clock';
import {
  readCityHistory,
  uniqueById,
  writeCityDataset,
  writeRegistry
} from './emit/datasetWriter';
import { writeSiteIndex } from './emit/siteIndex';
import { writeStreetIndex } from './emit/streetIndex';
import {
  describeUnknown,
  findUnknownPlaces,
  readUnknownPlaces,
  writeUnknownPlaces
} from './registry/unknownPlaces';
import { collectFrom } from './sources/collectSource';
import { SOURCES } from './sources/outageSources';
import { isoDate } from './time/serbianDate';

const REGISTRY_PATH = 'static/data/registry.json';
const FORECAST_DAYS = 7;

const RETAINED_PAST_DAYS: Record<Utility, number> = {
  [Utility.Electricity]: 1,
  [Utility.Water]: 7
};

interface Collection {
  outages: RawOutage[];
  unread: UnreadSource[];
}

async function loadPreviousRegistry(): Promise<Registry | undefined> {
  try {
    return JSON.parse(await readFile(REGISTRY_PATH, 'utf-8')) as Registry;
  } catch {
    return undefined;
  }
}

// Every source is a different host, so waiting for each in turn spent the run idle: the
// eighteen of them answer in seventeen seconds one after another and in three at once.
//
// A source that cannot be reached no longer fails the run. Niš refused the collector's
// user agent with 403 for a day and a half, which left it looking like a source that had
// stopped returning data, and the publish was abandoned -- taking the other seventeen
// sources and every city page with it. A host that will not answer is unreadable, not
// regressed, and the rest of the country is still worth publishing.
//
// What it must not do is pass for a quiet day, so the failure is recorded against the
// source, `lastComplete` stops advancing, and the check below reads it.
//
// Only the host is forgiven this way. A parser throwing is a bug rather than a bad
// afternoon, and it still fails the run naming the source it came from -- otherwise this
// would have turned every such bug into one quietly missing city.
async function collectAll(): Promise<Collection> {
  const previous = await readSourceHealth();
  const runs = await Promise.all(SOURCES.map(collectFrom));

  const current: SourceHealth = {};
  const collected: RawOutage[] = [];
  const unread: UnreadSource[] = [];

  // Reported and concatenated in the order SOURCES declares rather than the order they
  // happened to finish, so the log reads the same way every run and so does the dataset.
  for (const { source, outages, lines, unreadable, branches } of runs) {
    console.log(`fetching ${source.label}`);
    lines.forEach((line) => console.warn(line));
    console.log(`  ${outages.length} entries`);

    const health = record(previous, source.id, outages.length, unreadable);
    current[source.id] = health;
    collected.push(...outages);

    if (unreadable.length > 0) {
      unread.push({
        provider: source.provider,
        branches,
        lastReadAt: health.lastReadAt ?? null
      });
    }
  }

  reportUnreadable(current);

  const quietByNature = new Set(
    SOURCES.filter((source) => source.silenceIsExpected).map((source) => source.id)
  );

  const regressions = findRegressions(previous, current, quietByNature);

  if (regressions.length > 0 && !isOverridden()) {
    console.error('\nrefusing to publish — a source stopped returning data:');
    regressions.forEach((line) => console.error(`  ${line}`));
    console.error('\nEach of these was read without trouble and yielded nothing, so check');
    console.error('the parsers against the live pages. Set ALLOW_EMPTY_SOURCES=1 to');
    console.error('publish anyway if the silence is genuine.');
    process.exit(1);
  }

  await writeSourceHealth(current);
  return { outages: collected, unread };
}

// A feed nobody can read is not a quiet feed, and the run goes on regardless: the rest
// of the country is still worth publishing, and the places behind that feed are better
// off with an empty page than with yesterday's outages presented as today's. The record
// keeps the gap so a page saying nothing can be told apart from a page with nothing
// to say.
function reportUnreadable(current: SourceHealth): void {
  for (const [id, run] of Object.entries(current)) {
    if (!run.unreadable?.length) {
      continue;
    }

    console.warn(`\n${id}: ${run.unreadable.length} feed(s) unreadable this run`);
    console.warn(`  last complete run: ${run.lastComplete ?? 'never'}`);
  }
}

// Counts today and everything announced after it, matching what a city page shows.
// Anything narrower hides tomorrow's outages from the overview and disagrees with
// the per-city tiles.
function summarise(outages: RawOutage[]): DailySummary {
  const today = isoDate(0);
  const upcoming = outages.filter((outage) => outage.date >= today);

  return {
    date: today,
    electricityOutages: upcoming.filter((outage) => outage.utility === Utility.Electricity).length,
    waterOutages: upcoming.filter((outage) => outage.utility === Utility.Water).length,
    affected: affectedCities(upcoming)
  };
}

// Keyed by the id the table links and keys its rows with, never by the name: two
// spellings of one municipality slug to one page, and two rows carrying one id is a
// duplicate key the moment the overview renders.
function affectedCities(outages: RawOutage[]): AffectedCity[] {
  const byCity = new Map<string, AffectedCity>();

  for (const outage of outages) {
    const name = parentCity(outage.branchCyrillic, outage.cityNameCyrillic);
    const id = toSlug(name);
    const entry = byCity.get(id) ?? {
      id,
      nameCyrillic: name,
      electricityOutages: 0,
      waterOutages: 0,
      days: {}
    };
    const days: Record<string, DayCounts> = entry.days ?? {};
    const day: DayCounts = days[outage.date] ?? [0, 0];

    if (outage.utility === Utility.Electricity) {
      entry.electricityOutages += 1;
    } else {
      entry.waterOutages += 1;
    }

    day[DAY_COUNT_INDEX[outage.utility]] += 1;

    days[outage.date] = day;
    entry.days = days;

    byCity.set(id, entry);
  }

  return [...byCity.values()].sort(
    (left, right) =>
      right.electricityOutages + right.waterOutages -
        (left.electricityOutages + left.waterOutages) ||
      left.nameCyrillic.localeCompare(right.nameCyrillic, 'sr')
  );
}

// Written to static/data rather than only logged, so the CI job commits it and the
// next run can say how long a name has been arriving. Nothing reads it at runtime.
async function reportUnknownPlaces(outages: RawOutage[]): Promise<void> {
  const places = findUnknownPlaces(outages, await readUnknownPlaces());
  await writeUnknownPlaces(places);

  const lines = describeUnknown(places);

  if (lines.length === 0) {
    return;
  }

  console.warn('\nnames outside the seed lists:');
  lines.forEach((line) => console.warn(`  ${line}`));
}

async function run(): Promise<void> {
  const latest = isoDate(FORECAST_DAYS);

  const { outages, unread } = await collectAll();
  const collected = outages.map((outage) => ({
    ...outage,
    cityNameCyrillic: canonicalMunicipality(outage.branchCyrillic, outage.cityNameCyrillic),
    time: normaliseWindow(outage.time)
  }));

  const relevant = uniqueById(
    collected.filter((outage) => {
      const earliest = isoDate(-RETAINED_PAST_DAYS[outage.utility]);
      return outage.date >= earliest && outage.date <= latest;
    })
  );

  console.log(`\n${relevant.length} entries retained through ${latest}`);

  await reportUnknownPlaces(relevant);

  const previous = await loadPreviousRegistry();
  const registry = new CityRegistry(previous);
  const history = mergeHistory(previous?.history ?? [], totalsOn(relevant, isoDate(0)));

  for (const outage of relevant) {
    registry.observe(outage);
  }

  const generatedAt = new Date().toISOString();
  const cities = registry.all();
  const unavailable = gapsFor(unread, cities, generatedAt, previous);
  let populated = 0;

  const today = isoDate(0);

  // How precisely each city's announcements can be read is a running tally, not a verdict
  // on today: it decides whether a reader there is offered a subscription finer than the
  // whole municipality, and one quiet day should not take it away.
  const previousCoverage = await readCoverage();
  const coverage: Coverage = {};

  for (const city of cities) {
    const matching = relevant.filter((outage) => registry.matches(city, outage));
    const cityHistory = mergeHistory(await readCityHistory(city.id), totalsOn(matching, today));
    const written = await writeCityDataset(city, matching, cityHistory);

    coverage[city.id] = tally(previousCoverage, city, matching);

    if (written > 0) {
      populated += 1;
    }
  }

  await writeCoverage(coverage);

  await writeRegistry(
    registry.toRegistry(
      summarise(relevant),
      history,
      SOURCES.map((source) => source.provider),
      unavailable,
      generatedAt
    )
  );
  await writeSiteIndex(cities, generatedAt);

  // Written here rather than imported once, so it follows the city list: a municipality
  // that gains a page gains its streets in the same run.
  const streets = await writeStreetIndex(cities);

  console.log(`wrote ${cities.length} cities (${populated} with active outages)`);
  console.log(`wrote ${streets} searchable streets`);

  const readable = describeCoverage(coverage);

  if (readable.length > 0) {
    console.log(`\naddress precision earned by ${readable.length} cities:`);
    readable.forEach((line) => console.log(`  ${line}`));
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
