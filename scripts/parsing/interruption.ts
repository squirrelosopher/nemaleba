import { sentencesOf } from './sentences';

// How the water utilities say that somebody is without water. One list for every parser:
// each used to keep its own, and each was short of a wording another one knew. Ruma's
// lacked "обустављено", so Klenak's weekly works never appeared; Požarevac's looked only
// for "искључење воде", so none of its faults did.
const WATER_SUPPLY = '(?:водоснабдевањ|снабдевањ\\p{L}*\\s+водом|испору[кц]\\p{L}*\\s+вод)';
const UP_TO_THREE_WORDS = '(?:[^\\s.]+\\s+){0,3}';

const INTERRUPTED = new RegExp(
  [
    'без\\s+(?:воде|водоснабдевања)',
    `прекид\\p{L}*\\s+(?:у\\s+|је\\s+)?${UP_TO_THREE_WORDS}${WATER_SUPPLY}`,
    `(?:прекинут|обустав)\\p{L}*\\s+${UP_TO_THREE_WORDS}${WATER_SUPPLY}`,
    `${WATER_SUPPLY}\\p{L}*\\s+${UP_TO_THREE_WORDS}(?:прекинут|обустав)`,
    '(?:искључењ|затварањ|нестан)\\p{L}*\\s+воде',
    'нема\\s+воде|неће\\s+бити\\s+воде'
  ].join('|'),
  'iu'
);

// Said about what may follow or what to do then, not about who has no water now. Zrenjanin
// opens every daily list with a paragraph of these.
const GENERAL_ADVICE =
  /^(?:уколико|ако|у\s+случају|након|убрзо|по\s+завршетку|подаци|објављен|у\s+наставку|молимо|моле\s+се|препоруч|постоји\s+могућност|о\s+евентуалн)/iu;
// Over, not going to be over: "водоснабдевање је нормализовано" against "дошло је до
// прекида, који ће бити отклоњен до 15 часова".
const DONE = '(?:нормализован|успостављен|отклоњен|саниран)\\p{L}*';
const RESTORED = new RegExp(
  `(?<!\\p{L})(?:је|су)\\s+(?:\\p{L}+\\s+){0,2}${DONE}|${DONE}\\s+(?:је|су)(?!\\p{L})`,
  'iu'
);
// "неће бити прекида", "није без воде", "радови се изводе без прекида водоснабдевања".
const DENIED =
  /(?:неће|нема|није|нису)\s+(?:бити\s+|више\s+)?(?:\p{L}+\s+){0,2}(?:прекид|без\s+вод|обустав|искључењ)|неће\s+(?:\p{L}+\s+){0,2}(?:доћи|долазити)\s+до|без\s+(?:\p{L}+\s+)?прекида/iu;

// Shown to a reader as an outage, a sentence has to say that one happened, is happening or
// is coming. Zrenjanin's winter advice ("прекид водоснабдевања" as what frost leads to),
// its leak survey and its thanks for the patience all name an interruption and announce
// none.
const HAPPENS =
  /без\s+воде|дошло|дођ|доћи|долази|биће|уследи|имају|могу\s+имати|прекинут|обустав|у\s+прекиду|(?:неће\s+бити|нема)\s+воде/iu;
const COURTESY = /захваљуј|подразумева|избегн/iu;

/** Whether the sentence takes an interruption back: there will be none, or it is over. */
export function deniesInterruption(sentence: string): boolean {
  return DENIED.test(sentence) || RESTORED.test(sentence);
}

/** Whether the text says, in any of the utilities' wordings, that water is cut off. */
export function mentionsInterruption(text: string): boolean {
  return sentencesOf(text).some(
    (sentence) => INTERRUPTED.test(sentence) && !deniesInterruption(sentence)
  );
}

/** Whether the sentence, on its own, tells a reader enough to be shown as an outage. */
export function standsAlone(sentence: string): boolean {
  return (
    mentionsInterruption(sentence) &&
    HAPPENS.test(sentence) &&
    !GENERAL_ADVICE.test(sentence) &&
    !COURTESY.test(sentence)
  );
}
