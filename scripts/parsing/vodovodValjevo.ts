import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { toCyrillic } from '../../src/lib/text/serbianScript';
import { collapseWhitespace, decodeEntities, stripTags } from './html';
import { announcedDays, onEachDay } from './dates';
import { mentionsInterruption } from './interruption';
import { timeWindowIn } from './timeWindow';

const CITY = 'Ваљево';
const EMERGENCY = /квар|хавариј|оштећењ/i;
const MAX_NOTE_LENGTH = 500;

function inCyrillic(html: string): string {
  return toCyrillic(collapseWhitespace(decodeEntities(stripTags(html))));
}

export function parseValjevoAnnouncement(
  title: string,
  content: string,
  postedAt: string,
  sourceUrl: string
): RawOutage[] {
  const body = inCyrillic(content);

  if (!mentionsInterruption(body)) {
    return [];
  }

  const heading = inCyrillic(title);

  return onEachDay(announcedDays([body, heading], postedAt), {
    utility: Utility.Water,
    kind: EMERGENCY.test(body) ? OutageKind.Emergency : OutageKind.Planned,
    cityNameCyrillic: CITY,
    branchCyrillic: CITY,
    areaLabel: CITY,
    time: timeWindowIn(body),
    streets: [],
    reason: null,
    note: body.slice(0, MAX_NOTE_LENGTH),
    sourceUrl
  });
}
