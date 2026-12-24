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
  Fault,
  isOverridden,
  readSourceHealth,
  record,
  regressionOf,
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
import { carriedForward } from './registry/carriedForward';
import { mergeHistory, totalsOn } from './registry/dailyHistory';
import { gapsFor, type UnreadSource } from './registry/sourceGaps';
import { normaliseWindow } from './parsing/clock';
import {
  readCityDatasets,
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
import { collectFrom, type SourceRunResult } from './sources/collectSource';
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

// Losing this many at once is this machine's network and not theirs: on 26 and 27 November
// ten of the eighteen "failed" in the same minute and were all back an hour later. The site
// already being served is better than one that knows nothing.
const MAX_SHARE_UNREACHABLE = 0.5;

// Every source is a different host, so waiting for each in turn spent the run idle: the
// eighteen of them answer in seventeen seconds one after another and in three at once.
//
// No single source stops the publish, whatever is wrong with it. Niš refusing the
// collector's user agent once held the whole country's pages back for a day and a half, and
// one utility's redesign would have done it again. What a failed source must not do is pass
// for a quiet day: the cities behind it are marked unverified, `lastComplete` stops
// advancing, and `scripts/ci/reportHealth.ts` tells the maintainer.
async function collectAll(): Promise<Collection> {
  const previous = await readSourceHealth();
  const runs = (await Promise.all(SOURCES.map(collectFrom))).map((run) =>
    questioned(run, previous)
  );

  const unreachable = runs.filter(({ fault, outages }) => fault === Fault.Unreachable && outages.length === 0);

  if (unreachable.length > SOURCES.length * MAX_SHARE_UNREACHABLE) {
    unreachable.forEach(({ source, unreadable }) => console.error(`  ${source.id}: ${unreadable[0]}`));
    throw new Error(`${unreachable.length} of ${SOURCES.length} sources unreachable; publishing nothing`);
  }

  const current: SourceHealth = {};
  const collected: RawOutage[] = [];
  const unread: UnreadSource[] = [];

  // Reported and concatenated in the order SOURCES declares rather than the order they
  // happened to finish, so the log reads the same way every run and so does the dataset.
  for (const { source, outages, lines, unreadable, fault, branches } of runs) {
    console.log(`fetching ${source.label}`);
    lines.forEach((line) => console.warn(line));
    console.log(`  ${outages.length} entries`);

    const health = record(
      previous,
      source.id,
      outages.length,
      unreadable,
      new Date(),
      fault ?? undefined
    );
    current[source.id] = health;
    collected.push(...outages);

    if (unreadable.length > 0) {
      console.warn(`  not taken at its word (${fault}): ${unreadable.join('; ')}`);
      unread.push({
        provider: source.provider,
        branches,
        lastReadAt: health.lastReadAt ?? null
      });
    }
  }

  await writeSourceHealth(current);
  return { outages: collected, unread };
}

// A source read without trouble that yields nothing where it always yielded something. Set
// ALLOW_EMPTY_SOURCES=1 for a run in which the silence is known to be genuine.
function questioned(run: SourceRunResult, previous: SourceHealth): SourceRunResult {
  if (run.unreadable.length > 0 || isOverridden()) {
    return run;
  }

  const { source, outages } = run;
  const regression = regressionOf(previous[source.id], outages.length, source.silenceIsExpected);

  return regression ? { ...run, unreadable: [regression], fault: Fault.Silent } : run;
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

  const readNow = collected.filter((outage) => {
    const earliest = isoDate(-RETAINED_PAST_DAYS[outage.utility]);
    return outage.date >= earliest && outage.date <= latest;
  });

  await reportUnknownPlaces(readNow);

  const now = new Date();
  const generatedAt = now.toISOString();
  const today = isoDate(0);

  const previous = await loadPreviousRegistry();
  const registry = new CityRegistry(previous);

  for (const outage of readNow) {
    registry.observe(outage);
  }

  const cities = registry.all();
  const unavailable = gapsFor(unread, cities, generatedAt, previous);
  const known = carriedForward(
    await readCityDatasets(cities),
    unavailable,
    new Set(outages.map((outage) => outage.sourceUrl)),
    today,
    now
  );

  // What was read now goes last, so where both have an announcement the fresh one stands.
  const relevant = uniqueById([...known, ...readNow]);

  console.log(`\n${relevant.length} entries retained through ${latest}`);

  if (known.length > 0) {
    console.log(`  up to ${known.length} of them known from an earlier run, their source being unreadable`);
  }

  const history = mergeHistory(
    previous?.history ?? [],
    totalsOn(relevant, today),
    new Set(unavailable.map((gap) => gap.utility))
  );
  let populated = 0;

  // How precisely each city's announcements can be read is a running tally, not a verdict
  // on today: it decides whether a reader there is offered a subscription finer than the
  // whole municipality, and one quiet day should not take it away.
  const previousCoverage = await readCoverage();
  const coverage: Coverage = {};

  for (const city of cities) {
    const matching = relevant.filter((outage) => registry.matches(city, outage));
    const cityHistory = mergeHistory(
      await readCityHistory(city.id),
      totalsOn(matching, today),
      new Set(unavailable.filter((gap) => gap.cityIds.includes(city.id)).map((gap) => gap.utility))
    );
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
