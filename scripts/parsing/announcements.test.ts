import { describe, expect, it } from 'vitest';
import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind } from '../../src/lib/domain/utility';
import { parseBvkFaults, parseBvkPlannedWorks } from './bvkPages';
import { parseNisAnnouncement } from './naissusNis';
import { announcementAsText } from './unparsedAnnouncement';
import { parseNoviSadAnnouncement } from './vikNoviSad';
import { parseCacakNotice } from './vodovodCacak';
import { parseKrusevacNotice } from './vodovodKrusevac';
import { parseLeskovacNotices } from './vodovodLeskovac';
import { parsePozarevacNotices } from './vodovodPozarevac';
import { parseRumaAnnouncement } from './vodovodRuma';
import { parseUziceNotice, readUziceArticle, uziceArticlePaths } from './vodovodUzice';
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

describe('Kruševac', () => {
  const read = (content: string, posted = '2026-12-24') =>
    parseKrusevacNotice(content, posted, SOURCE);
  const places = (rows: RawOutage[]) => rows.map((row) => [row.areaLabel, ...row.streets]);

  it('gives every settlement of a notice a row with its own streets', () => {
    const rows = read(
      '<p>Због санације квара на водоводној мрежи дана 24.12.2026.године од 08.00 до 15.00 часова без воде ће бити Крушевац - Милића од Мачве; Пакашница - Војводе Мишића (од касарне до краја насеља) и пратеће улице; Себечевац.</p>'
    );

    expect(places(rows)).toEqual([
      ['Крушевац', 'Милића од Мачве'],
      ['Пакашница', 'Војводе Мишића (од касарне до краја насеља) и пратеће улице'],
      ['Крушевац', 'Себечевац']
    ]);
    expect(rows.every(({ time }) => time?.start === '08:00' && time.end === '15:00')).toBe(true);
    expect(rows.every(({ kind }) => kind === OutageKind.Emergency)).toBe(true);
  });

  it('reads a list that goes on in the next paragraph', () => {
    expect(
      places(
        read(
          '<p>Због реконструкције водоводне мреже дана 06.11.2026.године од 08.00 до 15.00 часова без воде ће бити Крушевац -</p><p>Милетине буне (од Краља Милутина до Цанкареве), Хиландарска.</p>'
        )
      )
    ).toEqual([['Крушевац', 'Милетине буне (од Краља Милутина до Цанкареве)', 'Хиландарска']]);
  });

  it('keeps the hours of each part of a sentence that gives two', () => {
    const rows = read(
      '<p>Због оштећења водоводне мреже дана 04.09.2026. године, до 18.00 часова без воде ће бити Здравиње, а до 20.00 часова без воде ће бити део Падежа (од Дома до краја села) и Вратаре.</p>'
    );

    expect(rows.map(({ date, time, streets }) => [date, time?.end, streets])).toEqual([
      ['2026-09-04', '18:00', ['Здравиње']],
      ['2026-09-04', '20:00', ['део Падежа (од Дома до краја села)', 'Вратаре']]
    ]);
  });

  it('does not lose a list to the water tank mentioned inside it', () => {
    expect(
      places(
        read(
          '<p>Дана 24.08.2026.године од 08.00 до 15.00 часова без воде ће бити Крушевац - Пушкинова, Босанска где je за кориснике постављене цистерна са пијаћом водом код вртића, Саве Мркаља.</p>'
        )
      )
    ).toEqual([['Крушевац', 'Пушкинова', 'Босанска', 'Саве Мркаља']]);
  });

  it('names both villages of "Велика и Мала Врбница"', () => {
    expect(
      places(read('<p>Дана 18.03.2026. године без воде ће бити Жабаре, Велика и Мала Врбница.</p>'))
    ).toEqual([['Крушевац', 'Жабаре', 'Велика Врбница', 'Мала Врбница']]);
  });

  it('shows a warning in its own words, without a street it does not promise', () => {
    const rows = read(
      '<p>Дана 30.11.2026. године, у сеоским насељима Станци, Бован и Пасјак може доћи до привременог прекида у водоснабдевању.</p>'
    );

    expect(rows).toMatchObject([{ date: '2026-11-30', areaLabel: 'Крушевац', streets: [] }]);
    expect(rows[0].note).toContain('Станци, Бован и Пасјак');
  });

  it.each([
    '<p>За кориснике који су остали без воде биће постављене цистерне са пијаћом водом на следећим локацијама:</p><p>- Срње – код продавнице;</p>',
    '<p>Услед извођења радова одређује се затварање за саобраћај део улице Жртава фашизма.</p>',
    '<p>Због техничког квара на телефонској централи онемогућена је комуникација путем фиксне телефоније.</p>'
  ])('makes no row of %s', (content) => {
    expect(read(content)).toEqual([]);
  });
});

describe('Užice', () => {
  const read = (title: string, content: string, posted: string) =>
    parseUziceNotice(title, content, posted, SOURCE);

  it('reads a numbered list past the numbers and the names inside it', () => {
    const [row] = read(
      'Obaveštenje o prekidu vodosnadbevanja 29.04.2026.',
      '<p>U sredu 29.04.2026. godine u periodu od 09:00h do 15h bez vode će ostati potrošači sledećih ulica:</p><div>1. Donji deo ulice Olge Đurović do broja 26</div><div>2.Beogradska -gornji deo od broja 13</div><div>3. Mijaila Radovića</div><p>Za sve vreme prekida biće postavljena cisterna.</p>',
      '2026-04-28'
    );

    expect(row).toMatchObject({
      date: '2026-04-29',
      kind: OutageKind.Planned,
      time: { start: '09:00', end: '15:00' },
      streets: [
        'Доњи део улице Олге Ђуровић до броја 26',
        'Београдска -горњи део од броја 13',
        'Мијаила Радовића'
      ]
    });
  });

  it('keeps the streets that may lose water apart from those that will', () => {
    const rows = read(
      'Obaveštenje',
      '<p>U petak 14.08.2026. god. u periodu od 8-20h bez vode će biti potrošači ulice Miloša Perovića.</p><p>Povremeni prekidi za vreme izvođenja radova su mogući i u sledećim ulicama:</p><div>1. Koštička</div><div>2. Takovska</div><p>Napomena: Plan isključenja podložan je promenama.</p>',
      '2026-08-13'
    );

    expect(rows.map(({ date, streets }) => [date, streets])).toEqual([
      ['2026-08-14', ['Милоша Перовића']],
      ['2026-08-14', []]
    ]);
    expect(rows[1].note).toMatch(/^Повремени прекиди .* 1\. Коштичка 2\. Таковска$/);
  });

  it('reads a fault of the same day', () => {
    expect(
      read(
        'Kvar u ulici Doktora Ivana Ribara',
        '<p>Zbog pucanja cevi, danas oko 14 časova, bez vode su ostali potrošači u sledećih ulica koji se snabdevaju preko HS STJEPOVIĆA LUKA i to :</p><div>1.Ulica Doktora Ivana Ribara</div><div>2.Ulica Mocartova</div><p>Ekipe su na terenu.</p>',
        '2026-08-04'
      )
    ).toMatchObject([
      {
        date: '2026-08-04',
        kind: OutageKind.Emergency,
        streets: ['Доктора Ивана Рибара', 'Моцартова']
      }
    ]);
  });

  it('makes no outage of a repair nobody lost water over', () => {
    const content =
      '<p>Došlo je do havarije na vodovodnoj mreži. Snabdevanje vodom nije prekidano, tako da nijedan potrošač nije ostao bez vode.</p>';

    expect(read('Obaveštenje za javnost', content, '2026-12-15')).toEqual([]);
    expect(
      announcementAsText({ city: 'Ужице', title: '', content, postedAt: '2026-12-15', sourceUrl: SOURCE })
    ).toEqual([]);
  });

  const article = (day: string, month: string) =>
    `<article class="post blog-single-post"><span class="day">${day}</span> <span class="month">${month}</span><h2><a href="#">Kvar</a></h2><p>Bez vode.</p></article>`;

  it('dates an article, which names no year, in the last one that fits', () => {
    expect(readUziceArticle(article('30', 'Dec'), '2027-01-02').postedAt).toBe('2026-12-30');
    expect(readUziceArticle(article('02', 'Jan'), '2027-01-02').postedAt).toBe('2027-01-02');
  });

  it('fails the source over a page that is no longer the news or an article', () => {
    expect(() => uziceArticlePaths('<h1>Sajt u izradi</h1>')).toThrow('lists no articles');
    expect(() => readUziceArticle('<h1>Sajt u izradi</h1>', '2026-12-24')).toThrow('without a heading');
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
