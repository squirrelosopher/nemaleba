import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { announcedDays, onEachDay } from './dates';
import { textOf } from './html';
import { deniesInterruption, standsAlone } from './interruption';
import { sentencesOf } from './sentences';
import { timeWindowIn } from './timeWindow';
import { placesListed } from './waterInterruption';

const CITY = 'Крушевац';
const PARAGRAPH_END = /<\/p>|<br\s*\/?>/i;
// Two notices of November broke the line after "без воде ће бити Крушевац -".
const GOES_ON = /(?:[-–—]|без\s+воде\s+ће\s+(?:бити|остати)\s*:?)$/iu;
// "2026.годинедо 15.00 часова", "до 15. 00 часова", "дана 16.09 .2026. године".
const GLUED_YEAR = /(године)(?=(?:од|до)\s)/giu;
const PARTED_CLOCK = /(\d{1,2})\.\s(\d{2})(?=\s*часова)/gu;
const PARTED_DATE = /(\d{1,2}\.\d{1,2})\s+(?=\.\d{4})/gu;
// "до 18.00 часова без воде ће бити Здравиње, а до 20.00 часова без воде ће бити део Падежа".
const ANOTHER_WINDOW = /,\s+а\s+(?=(?:од|до)\s+\d)/iu;
// "без воде ће бити Крушевац - Милића од Мачве; Капиџија - Михајла Валтровића; Себечевац".
// One notice left the words out and went from the hours straight to the city.
const WITHOUT_WATER =
  /(?:без\s+воде\s+(?:ће\s+бити|ће\s+остати|(?:је|су)\s+остал\p{L}+)|ће\s+без\s+воде\s+(?:бити|остати)|часова(?=\s+Крушевац\s+[-–—]))\s*:?\s*(.+)$/iu;
// "део Улице др Батута без воде ће бити до сутрашњег дана": what follows is not a place.
const NOT_A_PLACE = /^(?:до|од|у|на|због|током)\s/iu;
const SETTLEMENT_WORD =
  /^(?:Крушевац\s+(?=ул)|(?:насељен[аоу]\s+мест[аоу]|насеља|насеље|насељу|улице|села|село)\s*:?\s+)/iu;
// A dash with a space beside it parts the settlement from its streets; one without belongs
// to a name ("Епс-а").
const AFTER_SETTLEMENT = /\s+[-–—]\s*|\s*[-–—]\s+/u;
// A settlement that follows a comma instead of a semicolon: "Дедина, Багдала - Његошева".
const NEXT_SETTLEMENT = /;|,\s+(?=\p{Lu}[\p{L}\d\s]*\s[-–—]\s+(?:\p{Lu}|пут|засеок))(?![^(]*\))/u;
// Where the water tanks stand, said to those already counted as without water.
const WATER_TANKS = /цистерн/iu;
const TANK_ASIDE = /\s*где\s+\S+\s+за\s+кориснике[^,;]*/giu;
// "дошло је до оштећења водоводне цеви у Немањиној улици, а нормализација водоснабдевања се
// очекује до 15 часова" says that there is no water without saying it.
const REPAIR_AWAITED = /(?:дошло\s+је|наставља\s+се).+нормализациј\p{L}*\s+(?:водо)?снабдевањ/iu;
const EMERGENCY = /квар|хавариј|оштећењ|пуцањ|невремен/iu;
const REASON_GIVEN = /због|услед/iu;

interface Place {
  areaLabel: string;
  streets: string[];
}

export function parseKrusevacNotice(
  content: string,
  postedAt: string,
  sourceUrl: string
): RawOutage[] {
  const paragraphs = paragraphsOf(content);
  const notice = paragraphs.join(' ');

  return paragraphs.flatMap(sentencesOf).flatMap((sentence) => {
    const said = sentence.replace(TANK_ASIDE, '');

    if (deniesInterruption(said) || WATER_TANKS.test(said)) {
      return [];
    }

    const emergency = EMERGENCY.test(REASON_GIVEN.test(said) ? said : notice);

    return said.split(ANOTHER_WINDOW).flatMap((clause) => {
      const places = placesIn(clause);
      const days = announcedDays([clause, said, notice], postedAt, said);

      return places.flatMap((place) =>
        onEachDay(days, {
          utility: Utility.Water,
          kind: emergency ? OutageKind.Emergency : OutageKind.Planned,
          cityNameCyrillic: CITY,
          branchCyrillic: CITY,
          ...place,
          time: timeWindowIn(clause),
          reason: null,
          note: sentence,
          sourceUrl
        })
      );
    });
  });
}

function paragraphsOf(content: string): string[] {
  return content
    .split(PARAGRAPH_END)
    .map((paragraph) =>
      textOf(paragraph)
        .replace(/\s+/g, ' ')
        .replace(GLUED_YEAR, '$1 ')
        .replace(PARTED_CLOCK, '$1.$2')
        .replace(PARTED_DATE, '$1')
    )
    .filter(Boolean)
    .reduce<string[]>((joined, paragraph) => {
      const previous = joined.at(-1);

      return previous && GOES_ON.test(previous)
        ? [...joined.slice(0, -1), `${previous} ${paragraph}`]
        : [...joined, paragraph];
    }, []);
}

function placesIn(clause: string): Place[] {
  const list = clause.match(WITHOUT_WATER)?.[1];

  if (list && !NOT_A_PLACE.test(list)) {
    return list.split(NEXT_SETTLEMENT).flatMap(placeOf);
  }

  // Without a list it is a warning ("може доћи до повремених искључења воде у Мудраковцу у
  // улицама ..."), and it is shown in its own words.
  return standsAlone(clause) || REPAIR_AWAITED.test(clause)
    ? [{ areaLabel: CITY, streets: [] }]
    : [];
}

// "Дедина - Косте Лукића и пратеће улице" is a settlement with its streets. An entry with no
// dash is a village, a quarter or a street, and nothing in it says which, so it is listed
// under the city by the name the utility gave it.
function placeOf(entry: string): Place[] {
  const text = entry.trim().replace(SETTLEMENT_WORD, '').replace(/\.$/, '');
  const dash = text.match(AFTER_SETTLEMENT);
  const settlement = dash ? text.slice(0, dash.index) : '';

  if (!dash || !settlement || settlement.includes('(')) {
    const streets = placesListed(text);

    return streets.length > 0 ? [{ areaLabel: CITY, streets }] : [];
  }

  return [
    {
      areaLabel: settlement,
      streets: placesListed(text.slice((dash.index ?? 0) + dash[0].length))
    }
  ];
}
