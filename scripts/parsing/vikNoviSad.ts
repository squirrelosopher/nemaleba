import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, Utility } from '../../src/lib/domain/utility';
import { announcedDays, onEachDay } from './dates';
import { collapseWhitespace, decodeEntities, stripTags } from './html';
import { deniesInterruption } from './interruption';
import { sentencesOf } from './sentences';
import { timeWindowIn } from './timeWindow';

const CITY = 'Нови Сад';
const MAX_STREET_LENGTH = 90;
// Supplied from Novi Sad and announced by it, but a municipality with a page of its own.
const NEIGHBOURING_MUNICIPALITIES = new Set(['Сремски Карловци']);

const WITHOUT_WATER = /без\s+воде/i;
const PLANNED = /планиран/i;
const AFTER_VERB = /бити\s+(.+?)\s*$/i;
const IN_AREA = /\s+у\s+([\p{Lu}][\p{L}\s]+)$/u;

// Announcements name the settlement in the locative ("у Петроварадину"), which reads
// wrong once it is lifted out of the sentence and shown as a label.
const NOMINATIVE: Record<string, string> = {
  Петроварадину: 'Петроварадин',
  'Сремској Каменици': 'Сремска Каменица',
  Ветернику: 'Ветерник',
  Футогу: 'Футог',
  Ковиљу: 'Ковиљ',
  Руменки: 'Руменка',
  Каћу: 'Каћ',
  Будисави: 'Будисава',
  Бегечу: 'Бегеч',
  Кисачу: 'Кисач',
  Ченеју: 'Ченеј',
  Степановићеву: 'Степановићево',
  'Новом Лединцима': 'Нови Лединци',
  'Старим Лединцима': 'Стари Лединци',
  'Сремским Карловцима': 'Сремски Карловци',
  Сремској: 'Сремска Каменица'
};

export function parseNoviSadAnnouncement(
  title: string,
  content: string,
  published: string,
  sourceUrl: string
): RawOutage[] {
  const heading = collapseWhitespace(decodeEntities(stripTags(title)));
  const body = collapseWhitespace(decodeEntities(stripTags(content)));

  return sentencesOf(body)
    .filter((sentence) => WITHOUT_WATER.test(sentence) && !deniesInterruption(sentence))
    .flatMap((raw) => {
    const sentence = `${raw.replace(/\.$/, '')}.`;
    // The title carries the day ("Сервисне информације за 8. 9. 2026."); a post titled
    // otherwise names it in the body, or says "сутра" in the sentence itself.
    const days = announcedDays([heading, sentence, body], published, `${heading} ${sentence}`);
    const tail = sentence.match(AFTER_VERB)?.[1]?.replace(/\.$/, '').trim() ?? '';
    const inflected = tail.match(IN_AREA)?.[1]?.trim();
    const area = inflected ? NOMINATIVE[inflected] ?? inflected : undefined;
    const street = inflected ? tail.replace(IN_AREA, '').trim() : tail;

    return onEachDay(days, {
      utility: Utility.Water,
      kind: PLANNED.test(sentence) ? OutageKind.Planned : OutageKind.Emergency,
      cityNameCyrillic: area && NEIGHBOURING_MUNICIPALITIES.has(area) ? area : CITY,
      branchCyrillic: CITY,
      areaLabel: area && area.length <= MAX_STREET_LENGTH ? area : CITY,
      time: timeWindowIn(sentence),
      streets: street && street.length <= MAX_STREET_LENGTH ? [street] : [],
      reason: null,
      note: sentence,
      sourceUrl
    });
  });
}
