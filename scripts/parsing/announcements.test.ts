import { describe, expect, it } from 'vitest';
import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind } from '../../src/lib/domain/utility';
import { parseBvkFaults, parseBvkPlannedWorks } from './bvkPages';
import { parseNisAnnouncement } from './naissusNis';
import { announcementAsText } from './unparsedAnnouncement';
import { parseNoviSadAnnouncement } from './vikNoviSad';
import { parseCacakNotice } from './vodovodCacak';
import { parseLeskovacNotices } from './vodovodLeskovac';
import { parsePozarevacNotices } from './vodovodPozarevac';
import { parseRumaAnnouncement } from './vodovodRuma';
import { parseWaterProse } from './waterProse';

// Announcements the utilities really published in late 2026 and the site did not show, or
// showed wrong. Every one was found by laying the parsed rows beside the page they came
// from: the counts looked healthy the whole time.
const SOURCE = 'https://example.rs/x';

function brief(row: RawOutage) {
  return { date: row.date, time: row.time, city: row.cityNameCyrillic, streets: row.streets };
}

describe('Leskovac', () => {
  // The notice stands outside the empty paragraph the editor leaves behind.
  const page = `<!-- NOVA SAOPSTENJA BEGIN-->
    <h3>Водоснабдевање</h3> <div class='dateandcategories'> <b>24.12.2026.</b> </div>
    <p style="text-align:left"></p><li>Због квара на водоводној цеви&nbsp;дошло је до прекида у водоснабдевању:</li><li>-у улици Задарској и Лазе Латаревића, тј. западном делу насељу "Стара сточна пијаца".</li><li>-у насељу Прибој и Залужње</li><li>Нормализација водоснабдевања се очекује до 15h.</li><p><br></p>
    <!-- NOVA SAOPSTENJA END-->`;

  it('reads a notice written outside the paragraphs, streets and settlements alike', () => {
    const rows = parseLeskovacNotices(page, SOURCE);

    expect(rows.map(brief)).toEqual([
      {
        date: '2026-12-24',
        time: { start: null, end: '15:00' },
        city: 'Лесковац',
        streets: ['Задарској', 'Лазе Латаревића', 'Прибој', 'Залужње']
      }
    ]);
  });
});

describe('Čačak', () => {
  it('dates the daily fault post by its title, not by the June day it was created', () => {
    const [row] = parseCacakNotice(
      'Радови на мрежи 24 децембар 2026',
      '<p>Квар на водоводној мрежи у улици Владана Шићевића, и на Старчевића путу.</p><p>Радови на канализационој мрежи у улици Радних Бригада.</p>',
      '2026-06-06T09:13:44',
      SOURCE
    );

    expect(row.date).toBe('2026-12-24');
    expect(row.dateNotStated).toBeUndefined();
    expect(row.kind).toBe(OutageKind.Emergency);
    expect(row.streets.join()).toContain('Владана Шићевића');
    expect(row.streets.join()).not.toContain('Радних Бригада');
  });
});

describe('Pančevo', () => {
  const read = (text: string) =>
    parseWaterProse(text, '2026-12-21T16:40:00', SOURCE, { city: 'Панчево' });

  it('reads "дошло је до прекида водоснабдевања у следећим улицама"', () => {
    const [row] = read(
      'Због хаварије на водоводној мрежи, данас у 16.30 часова дошло је до прекида водоснабдевања у следећим улицама: Милорада Павића, Крањчевићевој и Латица ружа.'
    );

    expect(row.time).toEqual({ start: '16:30', end: null });
    expect(row.streets).toEqual(['Милорада Павића', 'Крањчевићевој', 'Латица ружа']);
  });

  it('keeps a stretch with the street it is part of', () => {
    const [row] = read(
      'Од 9 часова без воде ће остати улице Дринска и Дунавска, као и Улица Бранка Радичевића, на потезу од Улице Моше Пијаде до Улице Светозара Милетића.'
    );

    expect(row.streets).toEqual([
      'Дринска',
      'Дунавска',
      'Бранка Радичевића, на потезу од Улице Моше Пијаде до Улице Светозара Милетића'
    ]);
  });
});

describe('Požarevac', () => {
  const entry = (heading: string, place: string, from: string, until: string) =>
    `<h3>${heading}</h3><p>${place}</p><div class="prose">Obaveštavamo Vas da će doći do isključenja vode.</div><span><strong>Od:</strong>&nbsp;${from}</span><span><strong>Do:</strong>&nbsp;${until}</span>`;

  it('reads faults, which its page heads "Kvar na mreži"', () => {
    const page =
      '<h3>Prijava kvara</h3>' +
      entry('Kvar na mreži - Naselje Busije - 22.12.2026', 'Naselje Busije', '22.12.2026 08:00', '22.12.2026 13:00');
    const [row, ...rest] = parsePozarevacNotices(page, SOURCE);

    expect(rest).toEqual([]);
    expect(row.kind).toBe(OutageKind.Emergency);
    expect(row.areaLabel).toBe('Насеље Бусије');
    expect(brief(row)).toMatchObject({ date: '2026-12-22', time: { start: '08:00', end: '13:00' } });
  });

  it('gives a fault that runs past midnight both its days', () => {
    const page = entry('Kvar na mreži - Druga zona - 03.12.2026', 'Druga zona', '03.12.2026 14:00', '04.12.2026 06:00');

    expect(parsePozarevacNotices(page, SOURCE).map(({ date, time }) => ({ date, time }))).toEqual([
      { date: '2026-12-03', time: { start: '14:00', end: null } },
      { date: '2026-12-04', time: { start: null, end: '06:00' } }
    ]);
  });

  it('fails the source over a notice it cannot date', () => {
    expect(() => parsePozarevacNotices('<h3>Kvar na mreži - Busije</h3><p>Busije</p>', SOURCE)).toThrow(
      /without a date/
    );
  });
});

describe('Ruma', () => {
  const read = (title: string, text: string) =>
    parseRumaAnnouncement(`Обавештење – ${title}`, text, '2026-12-04T11:26:00', SOURCE);

  it('reads "биће обустављено водоснабдевање"', () => {
    const [row] = read(
      'Кленак',
      'Дана 07.12.2026. године у периоду од 9.00 до 16.00 часова, ради извођења радова на локалном изворишту, биће обустављено водоснабдевање свих потрошача у насељу Кленак.'
    );

    expect(brief(row)).toMatchObject({ date: '2026-12-07', time: { start: '09:00', end: '16:00' }, city: 'Рума' });
  });

  it('files Врдник under Irig, whose settlement it is', () => {
    const rows = read('Врдник', 'Тренутно je без водоснабдевања део потрошача у Врднику.');

    expect(rows.map((row) => [row.cityNameCyrillic, row.areaLabel])).toEqual([['Ириг', 'Врдник']]);
  });

  it('gives a notice for both municipalities a row on each page', () => {
    const rows = read(
      'Рума, Ириг',
      'Дана 08.12.2026. године биће отежано водоснабдевање свих потрошача, са могућношћу потпуног прекида водоснабдевања.'
    );

    expect(rows.map((row) => row.cityNameCyrillic)).toEqual(['Рума', 'Ириг']);
  });

  it('reads both days of "24. и 25.11.2026."', () => {
    const rows = read('Кленак', 'Дана 24. и 25.11.2026. године биће обустављено водоснабдевање у насељу Кленак.');

    expect(rows.map((row) => row.date)).toEqual(['2026-11-24', '2026-11-25']);
  });
});

describe('Novi Sad', () => {
  const read = (text: string) =>
    parseNoviSadAnnouncement('Сервисне информације за 24. 12. 2026.', text, '2026-12-24T08:48:00', SOURCE);

  it('does not cut a street at the stop in "бр."', () => {
    const [row] = read(
      'Због радова на санацији хаварије без воде ће до 13 сати бити Улица Петефи Шандора (бр. 172 – 194) и околне улице. Постоји могућност да ће блокада бити продужена и проширена.'
    );

    expect(row.streets).toEqual(['Улица Петефи Шандора (бр. 172 – 194) и околне улице']);
  });

  it('files Sremski Karlovci on its own page and tells planned works from faults', () => {
    const [row] = read(
      'Због планираних радова на водоводној мрежи без воде ће до 14 сати бити Дунавска улица у Сремским Карловцима.'
    );

    expect(row.cityNameCyrillic).toBe('Сремски Карловци');
    expect(row.kind).toBe(OutageKind.Planned);
  });
});

describe('Niš', () => {
  it('keeps the whole name of a street called after a date', () => {
    const [row] = parseNisAnnouncement(
      'КВАРОВИ',
      'ПОПРАВКА КВАРА У НАСЕЉУ СТЕВАН СИНЂЕЛИЋ Биће у прекиду водоснабдевање до 15 часова у улици Булевар 12. фебруара, код броја 64.',
      '2026-12-23T08:36:00',
      SOURCE
    );

    expect(row.streets).toEqual(['Булевар 12. фебруара']);
  });
});

describe('BVK', () => {
  const planned = (title: string, text: string) =>
    `<h1>Планирани радови</h1><p data-title="${title}"></p><div class='toggle_content'><p>${text}</p></div></div>`;

  it('gives every municipality a shared notice names a row, with its hours', () => {
    const { outages } = parseBvkPlannedWorks(
      planned(
        '01.10.2026. Планирани радови на водоводној мрежи у општинама Барајево и Лазаревац',
        'Због планираних радова од 8 до 22 сата, без воде ће остати потрошачи у насељу Вранић, као и у насељима Врбовно и Степојевац.'
      ),
      SOURCE
    );

    expect(outages.map((row) => [row.cityNameCyrillic, row.time])).toEqual([
      ['Барајево', { start: '08:00', end: '22:00' }],
      ['Лазаревац', { start: '08:00', end: '22:00' }]
    ]);
  });

  it('does not take a maintenance page for a day without faults', () => {
    expect(parseBvkFaults('<h1>Сајт је у изради</h1>', SOURCE).unreadable).toHaveLength(1);
    expect(parseBvkPlannedWorks('<h1>Сајт је у изради</h1>', SOURCE).unreadable).toHaveLength(1);
  });
});

describe('an announcement no parser takes apart', () => {
  const read = (title: string, content: string) =>
    announcementAsText({ city: 'Зрењанин', title, content, postedAt: '2026-12-16T19:22:00', sourceUrl: SOURCE });

  // The whole city was without water that morning and its page said "no outages".
  it('is shown in its own words, on its own day', () => {
    const rows = read(
      'ЗБОГ РАДОВА НА ИЗВОРИШТУ ПРЕКИД ВОДОСНАБДЕВАЊА У ГРАДУ',
      'За четвртак 17. децембар су планирани радови на повезивању бунара. Планирано је да радови трају од 9 до 12 часова, када ће уследити и прекид водоснабдевања у целом граду. Захваљујемо се на стрпљењу због прекида водоснабдевања.'
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: '2026-12-17', time: { start: '09:00', end: '12:00' }, streets: [] });
    expect(rows[0].note).toContain('у целом граду');
    expect(rows[0].note).not.toContain('Захваљујемо');
  });

  it('reads a post written in Latin script', () => {
    expect(read('Obaveštenje', 'Zbog kvara je došlo do prekida vodosnabdevanja u naselju.')).toHaveLength(1);
  });

  it.each([
    ['winter advice', 'Заштитом водомера могу да избегну прекиде водоснабдевања и хаварије.'],
    ['a condition', 'Уколико се радови одуже, доћи ће до прекида водоснабдевања.'],
    ['a repair that is done', 'Прекид водоснабдевања је отклоњен и водоснабдевање је нормализовано.'],
    ['another subject', 'Отворено је наплатно место у Гимназијској улици.']
  ])('is not made out of %s', (_, text) => {
    expect(read('Обавештење', text)).toEqual([]);
  });
});

// Found by review: each of these read as the opposite, or on another day.
describe('what an announcement does not say', () => {
  const read = (content: string, title = 'Обавештење') =>
    announcementAsText({ city: 'Врање', title, content, postedAt: '2026-12-24T09:00:00', sourceUrl: SOURCE });

  it.each([
    ['Током радова неће бити прекида у водоснабдевању.'],
    ['Потрошачи више нису без воде.'],
    ['Квар је отклоњен и водоснабдевање је нормализовано након прекида.'],
    ['Радови се изводе без прекида водоснабдевања.']
  ])('"%s" is no outage', (text) => {
    expect(read(text)).toEqual([]);
    expect(parseWaterProse(text, '2026-12-24T09:00:00', SOURCE, { city: 'Панчево' })).toEqual([]);
  });

  it('a repair still to come does not end the outage it is about', () => {
    const [row] = read('Због квара је дошло до прекида водоснабдевања, који ће бити отклоњен до 15 часова.');

    expect(row).toMatchObject({ date: '2026-12-24', time: { start: null, end: '15:00' } });
  });

  it('no water at all is an outage, however it is negated', () => {
    expect(read('До завршетка радова неће бити воде у насељу.')).toHaveLength(1);
  });

  it('reads "сутра" where the water is spoken of, not only in the title', () => {
    expect(read('Сутра ће од 8 до 14 часова без воде бити улица Главна.')).toMatchObject([
      { date: '2026-12-25', time: { start: '08:00', end: '14:00' } }
    ]);
  });

  it.each([
    ['биће прекид водоснабдевања 25.12. и 26.12.2026. године', ['2026-12-25', '2026-12-26']],
    ['биће прекид водоснабдевања 25. и 26.12.2026. године', ['2026-12-25', '2026-12-26']],
    ['биће прекид водоснабдевања од 25. до 27.12.2026. године', ['2026-12-25', '2026-12-26', '2026-12-27']],
    ['биће прекид водоснабдевања од 25. до 27. децембра', ['2026-12-25', '2026-12-26', '2026-12-27']]
  ])('%s', (text, days) => {
    expect(read(text).map(({ date }) => date)).toEqual(days);
  });

  it('gives a Požarevac notice over several days each of them', () => {
    const page =
      '<h3>Isključenje vode - Centar - 22.12.2026</h3><p>Centar</p><div class="prose">Od 8 časova.</div>' +
      '<span>Od: 22.12.2026 08:00</span><span>Do: 24.12.2026 13:00</span>';

    expect(parsePozarevacNotices(page, SOURCE).map(({ date, time }) => [date, time])).toEqual([
      ['2026-12-22', { start: '08:00', end: null }],
      ['2026-12-23', null],
      ['2026-12-24', { start: null, end: '13:00' }]
    ]);
  });

  it('leaves Čačak alone on a day of sewer works or none', () => {
    const daily = (content: string) =>
      parseCacakNotice('Радови на мрежи 24 децембар 2026', content, '2026-06-06T09:13:44', SOURCE);

    expect(daily('Радови на канализационој мрежи у улици Радних Бригада.')).toEqual([]);
    expect(daily('Нема планираних радова на водоводној мрежи.')).toEqual([]);
  });

  it('does not lose a BVK notice whose municipality it cannot make out', () => {
    const page = `<h1>Планирани радови</h1><p data-title="24.12.2026. Радови у насељу"></p><div class='toggle_content'><p>Без воде ће остати потрошачи.</p></div></div>`;

    expect(parseBvkPlannedWorks(page, SOURCE)).toMatchObject({
      outages: [],
      unreadable: [expect.stringContaining('24.12.2026.')]
    });
  });
});
