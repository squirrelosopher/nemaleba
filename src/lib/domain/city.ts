import type { Outage } from './outage';
import type { Provider } from './provider';
import type { Utility } from './utility';

// Every city ships inside registry.json, which SvelteKit inlines into all 885 prerendered
// pages, so a field nobody reads is paid for 885 times. Whether a utility publishes for a
// place is answered by `providers` and `coversCity`, not from here.
export interface City {
  id: string;
  nameCyrillic: string;
  nameLatin: string;
  branchCyrillic: string;
}

export interface DailyTotals {
  date: string;
  electricityOutages: number;
  waterOutages: number;
}

export interface CityDataset {
  city: City;
  outages: Outage[];
  history: DailyTotals[];
}

// Electricity and water outages announced for one day, as a pair rather than an object:
// the summary is inlined into every prerendered page, so its keys are paid for each time.
export type DayCounts = [electricity: number, water: number];

export const DAY_COUNT_INDEX = { electricity: 0, water: 1 } as const;

export interface AffectedCity {
  id: string;
  nameCyrillic: string;
  electricityOutages: number;
  waterOutages: number;
  // The same totals split by date, so a reader who opens the page after midnight and
  // before the next run is not shown yesterday's outages as still ahead. Optional only
  // because registries written before it existed lack it.
  days?: Record<string, DayCounts>;
}

export interface DailySummary {
  date: string;
  electricityOutages: number;
  waterOutages: number;
  affected: AffectedCity[];
}

export interface SourceGap {
  providerId: string;
  utility: Utility;
  cityIds: string[];
  lastReadAt: string | null;
  unavailableSince: string;
}

export interface Registry {
  generatedAt: string;
  summary: DailySummary;
  history: DailyTotals[];
  providers: Provider[];
  cities: City[];
  unavailable?: SourceGap[];
}
