import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RawOutage } from '../../src/lib/domain/outage';
import { OutageKind, UTILITIES } from '../../src/lib/domain/utility';
import type { WordPressPost } from '../sources/wordPressPosts';
import { parseBorWorkPlan } from './vodovodBor';
import { parseBvkFaults, parseBvkPlannedWorks } from './bvkPages';
import { parseCacakNotice } from './vodovodCacak';
import { FeedReading, parseEpsFeed } from './epsTable';
import { parseGornjiMilanovacReport } from './jkpGornjiMilanovac';
import { parseIndjijaAnnouncement } from './vodovodIndjija';
import { parseKladovoNotice } from './jedinstvoKladovo';
import { parseKrusevacNotice } from './vodovodKrusevac';
import { parseLeskovacNotices } from './vodovodLeskovac';
import { parseNisAnnouncement } from './naissusNis';
import { parseNoviSadAnnouncement } from './vikNoviSad';
import { parsePozarevacNotices } from './vodovodPozarevac';
import { parseRumaAnnouncement } from './vodovodRuma';
import { parseUziceNotice, readUziceArticle } from './vodovodUzice';
import { parseValjevoAnnouncement } from './vodovodValjevo';
import { parseVikAnnouncement } from './vikAnnouncement';
import { parseVranjeAnnouncement } from './vodovodVranje';
import { NOMINATIVE } from './serbianPlaces';
import { dateFromPhrase } from './dates';
import { parseWaterProse } from './waterProse';
import { parseZrenjaninWorks } from './vikZrenjanin';

const FIXTURES = 'data/fixtures';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^\d{2}:\d{2}$/;
const CYRILLIC = /[Ѐ-ӿ]/;

function text(name: string): string {
  return readFileSync(`${FIXTURES}/${name}`, 'utf-8');
}

function posts(name: string): WordPressPost[] {
  return JSON.parse(text(name)) as WordPressPost[];
}

// Every source funnels its posts through the same shape, so one helper stands in for the
// adapter without pulling its I/O along.
function eachPost(
  name: string,
  parse: (post: WordPressPost) => RawOutage[]
): RawOutage[] {
  return posts(name).flatMap(parse);
}

// What a row has to be true of whatever produced it. A parser that starts inventing dates,
// dropping the city or handing back an empty label fails here rather than on the site,
// which is the only place the current source-health check would not notice: it counts
// rows, and a wrong row counts the same as a right one.
function expectWellFormed(outages: RawOutage[]): void {
  for (const outage of outages) {
    expect(UTILITIES).toContain(outage.utility);
    expect(Object.values(OutageKind)).toContain(outage.kind);

    expect(outage.date).toMatch(ISO_DATE);
    expect(Number.isNaN(Date.parse(outage.date))).toBe(false);

    expect(outage.cityNameCyrillic).toMatch(CYRILLIC);
    expect(outage.branchCyrillic).toMatch(CYRILLIC);
    expect(outage.areaLabel.trim()).not.toHaveLength(0);
    expect(outage.sourceUrl.trim()).not.toHaveLength(0);

    if (outage.time) {
      expect(outage.time.start ?? outage.time.end).toMatch(CLOCK);
    }

    for (const street of outage.streets) {
      expect(street.trim()).not.toHaveLength(0);
    }
  }
}

interface Case {
  name: string;
  parse: () => RawOutage[];
}

const CASES: Case[] = [
  {
    name: 'EPS Beograd',
    parse: () =>
      parseEpsFeed(text('eps-beograd.html'), 'Београд', 'https://elektrodistribucija.rs/x')
        .outages
  },
  {
    name: 'БВК кварови',
    parse: () =>
      parseBvkFaults(text('bvk-faults.html'), 'https://www.bvk.rs/kvarovi-na-mrezi/').outages
  },
  {
    name: 'БВК планирани радови',
    parse: () =>
      parseBvkPlannedWorks(text('bvk-planned.html'), 'https://www.bvk.rs/planirani-radovi/')
        .outages
  },
  {
    name: 'Наиссус Ниш',
    parse: () =>
      eachPost('naissus-nis.json', (post) =>
        parseNisAnnouncement(post.title.rendered, post.content.rendered, post.date, post.link)
      )
  },
  {
    name: 'Водовод Нови Сад',
    parse: () =>
      eachPost('novi-sad.json', (post) =>
        parseNoviSadAnnouncement(post.title.rendered, post.content.rendered, post.date, post.link)
      )
  },
  {
    name: 'Водовод Крагујевац, планирано',
    parse: () =>
      eachPost('kragujevac-planned.json', (post) =>
        parseVikAnnouncement(
          post.title.rendered,
          post.content.rendered,
          post.date,
          OutageKind.Planned,
          post.link
        )
      )
  },
  {
    name: 'Водовод Крагујевац, хаварије',
    parse: () =>
      eachPost('kragujevac-emergency.json', (post) =>
        parseVikAnnouncement(
          post.title.rendered,
          post.content.rendered,
          post.date,
          OutageKind.Emergency,
          post.link
        )
      )
  },
  {
    name: 'Водовод Зрењанин',
    parse: () =>
      eachPost('zrenjanin.json', (post) =>
        parseZrenjaninWorks(post.title.rendered, post.content.rendered, post.date, post.link)
      )
  },
  {
    name: 'Водовод Бор',
    parse: () =>
      eachPost('bor.json', (post) =>
        parseBorWorkPlan(post.title.rendered, post.content.rendered, post.date, post.link)
      )
  },
  {
    name: 'ЈКП Горњи Милановац',
    parse: () =>
      eachPost('gornji-milanovac.json', (post) =>
        parseGornjiMilanovacReport(
          post.title.rendered,
          post.content.rendered,
          post.date,
          post.link
        )
      )
  },
  {
    name: 'Водовод Рума',
    parse: () =>
      eachPost('ruma.json', (post) =>
        parseRumaAnnouncement(post.title.rendered, post.content.rendered, post.date, post.link)
      )
  },
  {
    name: 'Водовод Инђија, кварови',
    parse: () =>
      eachPost('indjija-faults.json', (post) =>
        parseIndjijaAnnouncement(post.content.rendered, post.date, post.link, OutageKind.Emergency)
      )
  },
  {
    name: 'Водовод Инђија, радови',
    parse: () =>
      eachPost('indjija-works.json', (post) =>
        parseIndjijaAnnouncement(post.content.rendered, post.date, post.link, OutageKind.Planned)
      )
  },
  {
    name: 'Водовод Ваљево',
    parse: () =>
      eachPost('valjevo.json', (post) =>
        parseValjevoAnnouncement(post.title.rendered, post.content.rendered, post.date, post.link)
      )
  },
  {
    name: 'Водовод Врање',
    parse: () =>
      eachPost('vranje.json', (post) =>
        parseVranjeAnnouncement(post.title.rendered, post.content.rendered, post.date, post.link)
      )
  },
  {
    name: 'Јединство Кладово',
    parse: () =>
      eachPost('kladovo.json', (post) =>
        parseKladovoNotice(post.title.rendered, post.content.rendered, post.date, post.link)
      )
  },
  {
    name: 'Водовод Чачак',
    parse: () =>
      eachPost('cacak.json', (post) =>
        parseCacakNotice(post.title.rendered, post.content.rendered, post.date, post.link)
      )
  },
  {
    name: 'Водовод Лесковац',
    parse: () =>
      parseLeskovacNotices(
        text('leskovac.html'),
        'https://www.vodovodle.rs/servisne-informacije.php'
      )
  },
  {
    name: 'Водовод Пожаревац',
    parse: () => parsePozarevacNotices(text('pozarevac.html'), 'https://vodovod012.rs/vesti')
  },
  {
    name: 'Водовод Крушевац',
    parse: () =>
      (JSON.parse(text('krusevac.json')) as { date: string; content: string }[]).flatMap(
        ({ date, content }) =>
          parseKrusevacNotice(content, date, 'https://vodovodks.rs/sr/informations/info-servis')
      )
  },
  {
    name: 'Водовод Ужице',
    parse: () =>
      [1, 2, 3, 4, 5].flatMap((place) => {
        const article = readUziceArticle(text(`uzice-${place}.html`), '2026-12-24');

        return parseUziceNotice(
          article.title,
          article.content,
          article.postedAt,
          'https://www.vodovod-ue.co.rs/vesti/aktuelnosti_1/x'
        );
      })
  },
  // Pančevo also reads a date from its own title and hands it over as `statedDate`; the
  // fixture case leaves it out, so both run the prose parser's own reading of the day.
  {
    name: 'Водовод Сремска Митровица',
    parse: () =>
      eachPost('sremska-mitrovica.json', (post) =>
        parseWaterProse(post.content.rendered, post.date, post.link, {
          city: 'Сремска Митровица',
          nominative: NOMINATIVE
        })
      )
  },
  {
    name: 'Водовод Панчево',
    parse: () =>
      eachPost('pancevo.json', (post) =>
        parseWaterProse(post.content.rendered, post.date, post.link, {
          city: 'Панчево',
          nominative: NOMINATIVE
        })
      )
  }
];

describe('parsers against captured fixtures', () => {
  it.each(CASES)('$name yields well-formed rows', ({ parse }) => {
    const outages = parse();

    expect(outages.length).toBeGreaterThan(0);
    expectWellFormed(outages);
  });

  // A digest rather than the rows themselves: the Belgrade feed alone carries street lists
  // thousands of characters long, and a snapshot nobody can read is a snapshot nobody
  // checks. Count, first and last still move the moment a parser changes its mind.
  it.each(CASES)('$name keeps its shape', ({ name, parse }) => {
    const outages = parse();

    expect({
      count: outages.length,
      first: outages[0],
      last: outages[outages.length - 1]
    }).toMatchSnapshot(name);
  });
});

describe('a feed with nothing in it', () => {
  // Distinguishing "no works announced" from "the page moved under us" is what the whole
  // source-health check rests on, so the quiet day is pinned as deliberately as a busy one.
  it('reads as empty rather than unreadable', () => {
    const feed = parseEpsFeed(text('eps-nis.html'), 'Ниш', 'https://elektrodistribucija.rs/x');

    expect(feed.reading).toBe(FeedReading.Empty);
    expect(feed.outages).toHaveLength(0);
  });
});

describe('Kragujevac announcements', () => {
  const SOURCE = 'https://jkpvik-kg.com/x';
  const PUBLISHED = '2026-12-10T08:00:00';

  it('reads the window a planned announcement states in prose', () => {
    const [outage] = parseVikAnnouncement(
      'Најава за искључење воде 12.12.2026.',
      '<p>Због неопходних радова на магистралном цевоводу дн 400 мм у Лазе Маринковића у суботу ' +
        '12.12.2026. године у временском периоду од 10:00 до 19:00 сати без воде ће остати ' +
        'потрошачи у следећим улицама: Таковској, Скопљанској и Војводе Глигора.</p>',
      PUBLISHED,
      OutageKind.Planned,
      SOURCE
    );

    expect(outage.time).toEqual({ start: '10:00', end: '19:00' });
    expect(outage.streets).toEqual(['Таковској', 'Скопљанској', 'Војводе Глигора']);
  });

  it('keeps an initial inside a street name rather than splitting a sentence on it', () => {
    const outages = parseVikAnnouncement(
      'Хаваријска искључења 09.12.2026.',
      '<p>Хаваријска искључења на дан 09.12.2026.</p>' +
        '<p>Осојак, ул. Др.Милева ( од 08:00 до 12:00 часова ), поправка уличне линије.</p>' +
        '<p>Колонија, угао Димитрија Туцовића – П.Стојановића ( од 12:00 до 16:00 часова ), ' +
        'поправка хидранта.</p>',
      PUBLISHED,
      OutageKind.Emergency,
      SOURCE
    );

    expect(outages.map((outage) => outage.areaLabel)).toEqual(['Осојак', 'Колонија']);
    expect(outages[0].streets).toEqual(['Др.Милева']);
    expect(outages[1].streets).toEqual(['угао Димитрија Туцовића – П.Стојановића']);
  });
});

describe('a day and month with no year', () => {
  it('belongs to the year nearest the publication', () => {
    expect(dateFromPhrase('у суботу, 2. јануара', '2026-12-30T09:00:00')).toBe('2027-01-02');
    expect(dateFromPhrase('у четвртак, 31. децембра', '2027-01-02T09:00:00')).toBe('2026-12-31');
    expect(dateFromPhrase('у петак, 29. августа', '2026-08-27T09:00:00')).toBe('2026-08-29');
  });
});

describe('Niš dates', () => {
  const SOURCE = 'https://naissus.info/x';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function nisPost(published: string): WordPressPost {
    const post = posts('naissus-nis.json').find((candidate) => candidate.date.startsWith(published));

    if (!post) {
      throw new Error(`No Naissus fixture post from ${published}`);
    }

    return post;
  }

  function nisRows(post: WordPressPost): RawOutage[] {
    return parseNisAnnouncement(post.title.rendered, post.content.rendered, post.date, post.link);
  }

  it('does not read the street "25. Маја" as the day of the works', () => {
    const rows = nisRows(nisPost('2026-09-01'));
    const street = rows.find((row) => row.note?.includes('25. Маја број 72'));

    expect(rows.map((row) => row.date)).not.toContain('2026-05-25');
    expect(street).toMatchObject({ date: '2026-09-01', dateNotStated: true });
  });

  it('does not read the house "8.марта 16" as the day of the works', () => {
    const rows = nisRows(nisPost('2026-09-04T08'));
    const street = rows.find((row) => row.note?.includes('8.марта 16'));

    expect(rows.map((row) => row.date)).not.toContain('2026-03-08');
    expect(street).toMatchObject({ date: '2026-09-04', dateNotStated: true });
  });

  it('still reads the day a weekend notice announces', () => {
    const rows = nisRows(nisPost('2026-09-04T14'));
    const saturday = rows.find((row) => row.note?.includes('У суботу 5. септембра'));

    expect(saturday?.date).toBe('2026-09-05');
    expect(saturday?.dateNotStated).toBeUndefined();
  });

  it('does not read "Булевар 12. фебруара" as a date', () => {
    const [row] = parseNisAnnouncement(
      'КВАРОВИ НА ВОДОВОДНОЈ МРЕЖИ',
      '<p>ПОПРАВКА КВАРА У НАСЕЉУ ЦЕНТАР Због квара до 14 часова без воде ће бити потрошачи ' +
        'у улици Булевар 12. фебруара.</p>',
      '2026-09-01T08:00:00',
      SOURCE
    );

    expect(row).toMatchObject({ date: '2026-09-01', dateNotStated: true });
  });

  it('falls back to the posting day, with a warning, for a date weeks away', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const [row] = parseNisAnnouncement(
      'ПЛАНИРАНИ РАДОВИ',
      '<p>ПЛАНИРАНИ РАДОВИ У НАСЕЉУ ЦЕНТАР У суботу 5. децембра планирани су радови у улици ' +
        'Обреновићевој од 8 до 14 часова.</p>',
      '2026-09-01T08:00:00',
      SOURCE
    );

    expect(row).toMatchObject({ date: '2026-09-01', dateNotStated: true });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('5. децембра'));
  });
});

describe('a day stated in the body wins over the posting day', () => {
  const SOURCE = 'https://example.rs/x';

  it('Sremska Mitrovica reads "21. августа 2026" from the fixture', () => {
    const post = posts('sremska-mitrovica.json').find((candidate) =>
      candidate.date.startsWith('2026-08-20')
    );
    const rows = parseWaterProse(post?.content.rendered ?? '', post?.date ?? '', SOURCE, {
      city: 'Сремска Митровица',
      nominative: NOMINATIVE
    });

    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.date === '2026-08-21')).toBe(true);
  });

  it('Sremska Mitrovica reads "12. јуна" with no year', () => {
    const [row] = parseWaterProse(
      '<p>Због планираних радова у петак, 12. јуна, у времену од 10 до 14 часова без воде ' +
        'ће бити потрошачи у улици Фрушкогорској.</p>',
      '2026-06-11T09:00:00',
      SOURCE,
      { city: 'Сремска Митровица', nominative: NOMINATIVE }
    );

    expect(row).toMatchObject({ date: '2026-06-12' });
    expect(row.dateNotStated).toBeUndefined();
  });

  it('Pančevo reads "1. септембра 2026" from the fixture', () => {
    const post = posts('pancevo.json').find((candidate) => candidate.date.startsWith('2026-08-31'));
    const rows = parseWaterProse(post?.content.rendered ?? '', post?.date ?? '', SOURCE, {
      city: 'Панчево',
      nominative: NOMINATIVE
    });

    expect(rows.map((row) => row.date)).toContain('2026-09-01');
  });

  it('Novi Sad reads the body when the title carries no date', () => {
    const [row] = parseNoviSadAnnouncement(
      'Сервисне информације',
      '<p>Због радова у суботу, 12. септембра, од 8 до 13 сати без воде ће бити Футошка улица.</p>',
      '2026-09-11T09:00:00',
      SOURCE
    );

    expect(row).toMatchObject({ date: '2026-09-12' });
  });

  it('Ruma reads "дана 12. јуна" with no year', () => {
    const [row] = parseRumaAnnouncement(
      'Обавештење – Рума',
      '<p>Дана 12. јуна у периоду од 8 до 12 часова без водоснабдевања ће остати потрошачи: ' +
        'Главна улица.</p>',
      '2026-06-10T09:00:00',
      SOURCE
    );

    expect(row).toMatchObject({ date: '2026-06-12', kind: OutageKind.Planned });
  });

  it('Inđija reads "у четвртак, 16. априла" with no year', () => {
    const [row] = parseIndjijaAnnouncement(
      '<p>Обавештавају се потрошачи у насељу Марадик, да ће у четвртак, 16. априла, у периоду ' +
        '8-12 часова бити прекинуто водоснабдевање.</p>',
      '2026-04-15T09:00:00',
      SOURCE,
      OutageKind.Planned
    );

    expect(row).toMatchObject({ date: '2026-04-16' });
  });

  it('Bor reads the body when the title carries no date', () => {
    const [row] = parseBorWorkPlan(
      'Dnevni plan rada',
      '<h3>Dnevni plan rada (Utorak) 08.09.2026. god.</h3>' +
        '<p><b>1. Sanacija kvarova na vodovodnoj mreži:</b></p><ul><li>Gornja zona</li></ul>',
      '2026-09-07T09:00:00',
      SOURCE
    );

    expect(row).toMatchObject({ date: '2026-09-08' });
  });
});

describe('works over several days', () => {
  const SOURCE = 'https://example.rs/x';

  it('gives "од 01.12. до 03.12.2026." a row for each day', () => {
    const rows = parseIndjijaAnnouncement(
      '<p>Обавештавају се потрошачи у насељу Бешка да ће од 01.12. до 03.12.2026. године, ' +
        'у периоду од 8 до 14 часова, бити прекинуто водоснабдевање.</p>',
      '2026-11-30T09:00:00',
      SOURCE,
      OutageKind.Planned
    );

    expect(rows.map((row) => row.date)).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });

  it('gives Čačak\'s "15.-17.08.2026." a row for each day', () => {
    const rows = parseCacakNotice(
      'Извођење радова на раскрсници улица Немањине и Кнеза Милоша у периоду 15.-17.08.2026. године',
      '',
      '2026-08-14T09:00:00',
      SOURCE
    );

    expect(rows.map((row) => row.date)).toEqual(['2026-08-15', '2026-08-16', '2026-08-17']);
  });

  it('stops at fourteen days', () => {
    const rows = parseIndjijaAnnouncement(
      '<p>Обавештавају се потрошачи у насељу Бешка да ће од 01.12. до 31.12.2026. године ' +
        'бити прекинуто водоснабдевање.</p>',
      '2026-11-30T09:00:00',
      SOURCE,
      OutageKind.Planned
    );

    expect(rows).toHaveLength(14);
    expect(rows.at(-1)?.date).toBe('2026-12-14');
  });
});

// The markup BVK wraps each dated toggle in, reduced to what the parsers read.
function bvkToggle(title: string, content: string): string {
  return (
    `<p data-title="${title}">${title}</p><div class='toggle_wrap'>` +
    `<div class='toggle_content invers-color ' itemprop="text" >${content}</div></div></div>`
  );
}

describe('BVK planned works', () => {
  const SOURCE = 'https://www.bvk.rs/planirani-radovi/';

  it('gives each municipality of a shared notice its own row', () => {
    const rows = parseBvkPlannedWorks(text('bvk-planned.html'), SOURCE).outages.filter(
      (row) => row.date === '2026-09-04'
    );

    expect(rows.map((row) => row.cityNameCyrillic)).toEqual(['Звездара', 'Земун']);
    expect(rows[0].time).toEqual({ start: '08:30', end: '18:00' });
    expect(rows[1].time).toEqual({ start: '09:00', end: '22:00' });
    expect(rows[1].streets).toContain('Храста лужњака');
  });

  it('drops the list lead from the streets', () => {
    const vracar = parseBvkPlannedWorks(text('bvk-planned.html'), SOURCE).outages.find(
      (row) => row.cityNameCyrillic === 'Врачар'
    );

    expect(vracar?.streets[0]).toBe('Хаџи Мелентијевој (од Максима Горког до Петра Кочића)');
  });

  it('reports a dated toggle whose list yields no row as unreadable', () => {
    const feed = parseBvkPlannedWorks(
      bvkToggle(
        '10.09.2026. Планирани радови на водоводној мрежи',
        '<p>Радови на мрежи.</p><ul><li>Улица 1</li><li>Улица 2</li></ul>'
      ),
      SOURCE
    );

    expect(feed.outages).toHaveLength(0);
    expect(feed.unreadable).toEqual([expect.stringContaining('10.09.2026.')]);
  });
});

describe('BVK faults', () => {
  const SOURCE = 'https://www.bvk.rs/kvarovi-na-mrezi/';
  const HEADING = '<h1>Кварови на мрежи</h1>';
  const CONTENT =
    '<h1></h1><blockquote><h1 style="text-align: left;"></h1></blockquote>' +
    '<h1><span>ДО 15.00</span></h1><ul><li><strong>Врачар:</strong> Мачванска 4</li></ul>' +
    '<h1></h1>' +
    '<h1>ДО 18 ЧАСОВА</h1><ul><li><strong>Земун:</strong> Задругарска 2</li></ul>' +
    '<h1>ДО ЗАВРШЕТКА РАДОВА</h1><ul><li><strong>Гроцка:</strong> Моше Пијаде 5</li></ul>';

  it('keeps every section, whatever its heading says', () => {
    const feed = parseBvkFaults(HEADING + bvkToggle('08.09.2026.', CONTENT), SOURCE);

    expect(feed.outages.map((row) => [row.cityNameCyrillic, row.time])).toEqual([
      ['Врачар', { start: null, end: '15:00' }],
      ['Земун', { start: null, end: '18:00' }],
      ['Гроцка', null]
    ]);
    expect(feed.unreadable).toEqual([]);
  });

  it('reports a dated toggle whose list yields no row as unreadable', () => {
    const feed = parseBvkFaults(
      HEADING + bvkToggle('08.09.2026.', '<h1>ДО 15:00</h1><ul><li>Мачванска 4</li></ul>'),
      SOURCE
    );

    expect(feed.unreadable).toEqual([expect.stringContaining('08.09.2026.')]);
  });
});
