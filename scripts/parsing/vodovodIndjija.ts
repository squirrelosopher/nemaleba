import type { RawOutage } from '../../src/lib/domain/outage';
import type { OutageKind } from '../../src/lib/domain/utility';
import { Utility } from '../../src/lib/domain/utility';
import { collapseWhitespace, stripTags } from './html';
import { announcedDays, onEachDay } from './dates';
import { mentionsInterruption } from './interruption';
import { timeWindowIn } from './timeWindow';
import { splitStreetList } from './waterInterruption';

const CITY = 'Инђија';
const SETTLEMENT = /у\s+насељ[уи]\s+(\p{Lu}[\p{Ll}]+(?:\s+\p{Lu}[\p{Ll}]+){0,2})/u;
const STREET_LIST = /у\s+(?:следећим\s+)?улицама\s*:?\s*(.+)$/i;
const WHOLE_SETTLEMENT = /у\s+читавом\s+насељу/i;
const MAX_NOTE_LENGTH = 600;

export function parseIndjijaAnnouncement(
  content: string,
  postedAt: string,
  sourceUrl: string,
  kind: OutageKind
): RawOutage[] {
  const body = collapseWhitespace(stripTags(content).replace(/\s+/g, ' '));

  if (!mentionsInterruption(body)) {
    return [];
  }

  const listed = WHOLE_SETTLEMENT.test(body) ? '' : body.match(STREET_LIST)?.[1] ?? '';

  return onEachDay(announcedDays([body], postedAt), {
    utility: Utility.Water,
    kind,
    cityNameCyrillic: CITY,
    branchCyrillic: CITY,
    areaLabel: body.match(SETTLEMENT)?.[1]?.trim() ?? CITY,
    time: timeWindowIn(body),
    streets: splitStreetList(listed),
    reason: null,
    note: body.slice(0, MAX_NOTE_LENGTH),
    sourceUrl
  });
}
