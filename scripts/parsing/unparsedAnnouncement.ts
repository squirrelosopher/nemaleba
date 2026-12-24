import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { toCyrillic } from '../../src/lib/text/serbianScript';
import { announcedDays, onEachDay } from './dates';
import { textOf } from './html';
import { standsAlone } from './interruption';
import { sentencesOf } from './sentences';
import { timeWindowIn } from './timeWindow';

const EMERGENCY = /квар|хавариј|оштећењ|пуцањ/i;
const MAX_NOTE_LENGTH = 500;

export interface Announcement {
  city: string;
  title: string;
  content: string;
  postedAt: string;
  sourceUrl: string;
}

/**
 * An announcement no parser could take apart, kept as the sentences that say who is
 * without water. A post that mentions an interruption and yields nothing used to vanish,
 * and the city read "no outages": on 17 December the whole of Zrenjanin was without water
 * from nine to noon and the site said so nowhere. Nothing here is guessed -- there is no
 * street list, and the reader is shown the utility's own words.
 */
export function announcementAsText(announcement: Announcement): RawOutage[] {
  const heading = toCyrillic(textOf(announcement.title).replace(/\s+/g, ' '));
  const body = toCyrillic(textOf(announcement.content).replace(/\s+/g, ' '));
  const telling = sentencesOf(body).filter(standsAlone);

  if (telling.length === 0) {
    return [];
  }

  const said = telling.map((sentence) => sentence.replace(/\.$/, '')).join('. ');

  return onEachDay(announcedDays([heading, said, body], announcement.postedAt, `${heading} ${said}`), {
    utility: Utility.Water,
    kind: EMERGENCY.test(body) ? OutageKind.Emergency : OutageKind.Planned,
    cityNameCyrillic: announcement.city,
    branchCyrillic: announcement.city,
    areaLabel: announcement.city,
    time: timeWindowIn(said),
    streets: [],
    reason: null,
    note: `${said}.`.slice(0, MAX_NOTE_LENGTH),
    sourceUrl: announcement.sourceUrl
  });
}
