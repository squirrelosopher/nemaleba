import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { collapseWhitespace, stripTags } from './html';
import { announcedYearlessDays, onEachDay, postingDay, statedDaysIn } from './dates';
import { deniesInterruption, mentionsInterruption } from './interruption';
import { sentencesOf, streetsWithNumbers } from './sentences';
import { timeWindowIn } from './timeWindow';
import { splitStreetList } from './waterInterruption';
import { municipalityHolding } from '../registry/rgzPlaces';

const CITY = 'Рума';
// Ruma's waterworks supplies Irig too, and titles name settlements of either: Врдник is
// Irig's, so its outages belong on Irig's page and used to sit on Ruma's.
const SUPPLIED_MUNICIPALITIES = [CITY, 'Ириг'];
const TITLE_AREA = /^Обавештење\s*[-–—]\s*(.+)$/i;
// A repair under way on the mains is announced without saying the water is off.
const UNDER_REPAIR = /санациј[аеу]\s+квара|квар\s+на\s+водоводн/i;
const AFTER_CONSUMERS = /потрошач[аи][^:]*:\s*(.+)$/i;
const IN_SETTLEMENTS = /у\s+насељима\s+(.+)$/i;
// "у улици Вељка Дугошевића, Саве Ковачевића и Гробљанској у Руми", then "у Железничкој
// улици у Врднику". No " у " inside the second, so it starts at the street and not at "у
// току санација ..."; written with a leading ".*" it took seconds on a long post.
const STREET_LIST = /\sу\s+улиц(?:и|ама)\s+([^.]+?)(?=\s+у\s+\p{Lu}|\.|$)/u;
const IN_STREET = /\sу\s+((?:(?!\sу\s)[^,.])*?улиц\p{L}*[^,.]*)/iu;
const STREET_THEN_PLACE = /^(.+?)\s+у\s+\p{Lu}[\p{L}]+$/u;
const MAX_AREA_LENGTH = 60;
const MAX_NOTE_LENGTH = 600;

export function parseRumaAnnouncement(
  title: string,
  content: string,
  postedAt: string,
  sourceUrl: string
): RawOutage[] {
  const heading = collapseWhitespace(stripTags(title));
  const body = collapseWhitespace(stripTags(content).replace(/\s+/g, ' '));

  const underRepair = sentencesOf(body).some(
    (sentence) => UNDER_REPAIR.test(sentence) && !deniesInterruption(sentence)
  );

  if (!mentionsInterruption(body) && !underRepair) {
    return [];
  }

  const area = heading.match(TITLE_AREA)?.[1]?.trim() ?? CITY;
  const yearless = announcedYearlessDays(body, postedAt);
  const announced = statedDaysIn(body) ?? yearless;
  const days = announced ? { dates: announced } : postingDay(postedAt, body);

  const named = streetsWithNumbers(body, (held) => {
    const listed =
      held.match(AFTER_CONSUMERS)?.[1] ??
      held.match(IN_SETTLEMENTS)?.[1] ??
      held.match(STREET_LIST)?.[1] ??
      held.match(IN_STREET)?.[1] ??
      '';

    return splitStreetList(listed.replace(STREET_THEN_PLACE, '$1'));
  });

  return [...placesByMunicipality(area)].flatMap(([municipality, places]) => {
    const label = places.join(', ');

    return onEachDay(days, {
      utility: Utility.Water,
      kind: announced ? OutageKind.Planned : OutageKind.Emergency,
      cityNameCyrillic: municipality,
      branchCyrillic: CITY,
      areaLabel: label.length <= MAX_AREA_LENGTH ? label : municipality,
      time: timeWindowIn(body),
      streets: named.filter((street) => !area.includes(street)),
      reason: null,
      note: body.slice(0, MAX_NOTE_LENGTH),
      sourceUrl
    });
  });
}

// "Рума, Ириг" and "Вогањ и Стејановци": the title lists places, and the two municipalities
// it can span have a page each.
function placesByMunicipality(area: string): Map<string, string[]> {
  const found = new Map<string, string[]>();

  for (const place of area.split(/,|\sи\s/).map((name) => name.trim()).filter(Boolean)) {
    const municipality = SUPPLIED_MUNICIPALITIES.includes(place)
      ? place
      : municipalityHolding(place, SUPPLIED_MUNICIPALITIES) ?? CITY;

    found.set(municipality, [...(found.get(municipality) ?? []), place]);
  }

  return found;
}
