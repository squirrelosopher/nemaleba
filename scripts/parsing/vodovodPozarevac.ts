import type { RawOutage, TimeWindow } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { toCyrillic } from '../../src/lib/text/serbianScript';
import { collapseWhitespace, decodeEntities, stripTags } from './html';
import { clock, daysFrom, isoDateIn } from './dates';
import { timeWindowIn } from './timeWindow';

const CITY = 'Пожаревац';
const ENTRY = /<h3\b[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)(?=<h3\b|$)/gi;
const LOCATION = /<p\b[^>]*>([\s\S]*?)<\/p>/i;
const DESCRIPTION = /<div\b[^>]*class="[^"]*\bprose\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i;
// "Isključenje vode - ...", "Kvar na mreži - ...", "Havarija - ...". Faults are the larger
// half of what this page publishes and "Kvar" was missing here, so none of them was read.
// Anchored, since the page's own menu has a "Prijava kvara".
const OUTAGE_HEADING = /^(?:isključenje\s+vode|havarij|kvar|(?:planirani\s+)?radovi)/i;
const EMERGENCY_HEADING = /havarij|kvar/i;
// Every notice carries its own window: "Od: 22.12.2026 08:00", "Do: 22.12.2026 13:00".
const STATED_FROM = /Od:\s*(\d{1,2}\.\d{1,2}\.\d{4})\.?\s+(\d{1,2}):(\d{2})/i;
const STATED_UNTIL = /Do:\s*(\d{1,2}\.\d{1,2}\.\d{4})\.?\s+(\d{1,2}):(\d{2})/i;
const EMERGENCY_BODY = /квар|хавариј|оштећењ/i;
const MAX_NOTE_LENGTH = 400;

function text(html: string): string {
  return collapseWhitespace(decodeEntities(stripTags(html)));
}

export function parsePozarevacNotices(page: string, sourceUrl: string): RawOutage[] {
  return [...page.matchAll(ENTRY)].flatMap((entry) => {
    const heading = text(entry[1]);

    if (!OUTAGE_HEADING.test(heading)) {
      return [];
    }

    const days = statedDays(text(entry[2]).replace(/\s+/g, ' '), heading);

    // The page dates every notice twice over. One dated neither way means the markup moved
    // under the parser, which has to fail loudly rather than drop the notice.
    if (days.length === 0) {
      throw new Error(`Požarevac notice without a date: "${heading.slice(0, 80)}"`);
    }

    const where = text(entry[2].match(LOCATION)?.[1] ?? '');
    const body = toCyrillic(text(entry[2].match(DESCRIPTION)?.[1] ?? ''));
    const emergency = EMERGENCY_HEADING.test(heading) || EMERGENCY_BODY.test(body);

    return days.map(({ date, time, hoursStated }) => ({
      utility: Utility.Water,
      kind: emergency ? OutageKind.Emergency : OutageKind.Planned,
      date,
      cityNameCyrillic: CITY,
      branchCyrillic: CITY,
      areaLabel: where ? toCyrillic(where) : CITY,
      time: hoursStated ? time : timeWindowIn(body),
      streets: [],
      reason: null,
      note: body.slice(0, MAX_NOTE_LENGTH),
      sourceUrl
    }));
  });
}

interface StatedDay {
  date: string;
  time: TimeWindow | null;
  /** Set when the notice states its hours, so an empty window means the whole day. */
  hoursStated: boolean;
}

// A fault that runs past midnight ("Od: 03.12.2026 14:00 Do: 04.12.2026 06:00") is an
// evening on one day and a morning on the next.
function statedDays(details: string, heading: string): StatedDay[] {
  const from = details.match(STATED_FROM);
  const until = details.match(STATED_UNTIL);
  const firstDay = (from && isoDateIn(from[1])) ?? isoDateIn(heading);

  if (!firstDay) {
    return [];
  }

  const start = from && clock(from[2], from[3]);
  const end = until && clock(until[2], until[3]);
  const lastDay = until && isoDateIn(until[1]);

  if (!start || !end || !lastDay) {
    return [{ date: firstDay, time: null, hoursStated: false }];
  }

  const days = daysFrom(firstDay, lastDay) ?? [firstDay];

  if (days.length === 1) {
    return [{ date: firstDay, time: { start, end }, hoursStated: true }];
  }

  // Whole days in between carry no window, which the site shows as all day.
  return days.map((date, index) => {
    if (index === 0) {
      return { date, time: { start, end: null }, hoursStated: true };
    }

    return {
      date,
      time: index === days.length - 1 ? { start: null, end } : null,
      hoursStated: true
    };
  });
}
