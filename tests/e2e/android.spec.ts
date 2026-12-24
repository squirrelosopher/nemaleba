import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { CityDataset, Registry } from '../../src/lib/domain/city';

const now = new Date('2026-06-12T10:00:00Z');
const nis: CityDataset['city'] = {
  id: 'nis', nameCyrillic: 'Ниш', nameLatin: 'Niš', branchCyrillic: 'Ниш'
};
const outage = {
  kind: 'planned' as const, date: '2026-06-12', streets: [], reason: null, note: null
};
const schedule: CityDataset = {
  city: nis,
  history: [],
  outages: [
    {
      ...outage, id: 'power', utility: 'electricity', areaLabel: 'Центар',
      time: { start: '08:00', end: '10:00' }, sourceUrl: 'https://example.test/power'
    },
    {
      ...outage, id: 'water', utility: 'water', areaLabel: 'Палилула',
      time: { start: '13:00', end: '15:00' }, sourceUrl: 'https://example.test/water'
    }
  ]
};

const staleRegistry: Registry = {
  generatedAt: '2026-06-12T09:00:00Z',
  summary: { date: '2026-06-12', electricityOutages: 0, waterOutages: 0, affected: [] },
  history: [],
  cities: [nis],
  providers: [{
    id: 'jkp-naissus-nis', utility: 'water', nameCyrillic: 'Наиссус Ниш',
    phone: '0800 323 320', url: 'https://jkpnaissus.co.rs/', coverage: ['nis']
  }],
  unavailable: [{
    providerId: 'jkp-naissus-nis', utility: 'water', cityIds: ['nis'],
    lastReadAt: '2026-06-10T07:15:00Z', unavailableSince: '2026-06-10T08:00:00Z'
  }]
};

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
}

// Typing into a prerendered page before it has hydrated sets the value with nobody
// listening, so the list never opens. Slower CI WebKit hit that window now and then.
async function hydrated(page: Page): Promise<void> {
  await expect(page.locator('html')).not.toHaveAttribute('data-hydrating');
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

for (const query of ['Niš', 'Ниш']) {
  test(`finds Niš from ${query} and switches utility schedules by touch`, async ({ page }) => {
    await page.route('**/data/cities/nis.json', (route) => route.fulfill({ json: schedule }));
    await page.goto('/');
    await hydrated(page);
    await page.getByRole('combobox').fill(query);
    await page.getByRole('option', { name: 'Niš', exact: true }).tap();

    await expect(page).toHaveURL(/\/nis\/$/);
    await expect(page.getByRole('heading', { name: 'Niš', exact: true })).toBeVisible();
    const power = page.getByRole('button', { name: /^Struja/i });
    const water = page.getByRole('button', { name: /^Voda/i });

    await power.tap();
    await expect(power).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/08:00\s*–\s*10:00/)).toBeVisible();
    await water.tap();
    await expect(water).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(/13:00\s*–\s*15:00/)).toBeVisible();
    await expect(page.getByText(/08:00\s*–\s*10:00/)).toBeHidden();
    await expectNoHorizontalScroll(page);
  });
}

for (const query of ['Đenerala Kovačevića', 'Ђенерала Ковачевића']) {
  test(`finds the Kragujevac street from ${query}`, async ({ page }) => {
    await page.goto('/');
    await hydrated(page);
    await page.getByRole('combobox').fill(query);
    await page.getByRole('option', { name: /Đenerala Kovačevića\s+Kragujevac/ }).tap();

    await expect(page).toHaveURL(/\/kragujevac\/ulica\/djenerala-kovacevica\/$/);
    await expect(page.getByRole('heading', { name: 'Đenerala Kovačevića', exact: true })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
}

const staleCases = [
  {
    path: '/nis/', lang: 'sr-Latn', city: 'Niš',
    notice: 'Podaci iz izvora Naissus Niš nisu osveženi.',
    water: /^Voda/i, power: /^Struja/i, unverified: 'Podaci nisu potvrđeni'
  },
  {
    path: '/sr-cyr/nis/', lang: 'sr-Cyrl', city: 'Ниш',
    notice: 'Подаци из извора Наиссус Ниш нису освежени.',
    water: /^Вода/i, power: /^Струја/i, unverified: 'Подаци нису потврђени'
  },
  {
    path: '/en/nis/', lang: 'en', city: 'Niš',
    notice: 'Data from Naissus Niš is out of date.',
    water: /^Water/i, power: /^Power/i, unverified: 'Data not verified'
  }
];

for (const { path, lang, city, notice, water, power, unverified } of staleCases) {
  test(`shows the stale water source notice in ${lang}`, async ({ page }) => {
    // The static fallback loads the same app in the browser without a prerendered copy
    // of the registry, so the fixture goes through the production freshness checks.
    const fallback = fileURLToPath(new URL('../../build/404.html', import.meta.url));
    await page.route((url) => url.pathname === path, (route) => route.fulfill({ path: fallback }));
    await page.route('**/data/registry.json', (route) => route.fulfill({ json: staleRegistry }));
    await page.route('**/data/cities/nis.json', (route) => route.fulfill({ json: { ...schedule, outages: [] } }));
    await page.goto(path);

    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.getByRole('heading', { name: city, exact: true })).toBeVisible();
    const banner = page.getByRole('status').filter({ hasText: notice });
    const waterTile = page.getByRole('button', { name: water });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('09:15');
    await expect(waterTile).toContainText(unverified);
    await expect(page.getByRole('button', { name: power })).not.toContainText(unverified);
    await expectNoHorizontalScroll(page);
  });
}

test('says there is no water source rather than no water outages', async ({ page }) => {
  // Most municipalities have no water utility that publishes anything. Their water tile
  // read "no outages", and so did every link preview of their page.
  const fallback = fileURLToPath(new URL('../../build/404.html', import.meta.url));
  const unwatchedRegistry: Registry = {
    ...staleRegistry,
    generatedAt: now.toISOString(),
    providers: [{
      id: 'eps-distribucija', utility: 'electricity', nameCyrillic: 'ЕПС Дистрибуција',
      phone: '0800 360 300', url: 'https://elektrodistribucija.rs/', coverage: 'national'
    }],
    unavailable: []
  };
  await page.route((url) => url.pathname === '/nis/', (route) => route.fulfill({ path: fallback }));
  await page.route('**/data/registry.json', (route) => route.fulfill({ json: unwatchedRegistry }));
  await page.route('**/data/cities/nis.json', (route) => route.fulfill({ json: { ...schedule, outages: [] } }));
  await page.goto('/nis/');

  const water = page.getByRole('button', { name: /^Voda/i });
  await expect(water).toContainText('Nema izvora');
  await expect(water).not.toContainText('Nema isključenja');
  await water.tap();
  await expect(page.getByText('Nema izvora za vodu')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

// Everything below opens a page through the static fallback so the routed registry, not
// the one prerendered into the page, is what the app reads.
const fallback = fileURLToPath(new URL('../../build/404.html', import.meta.url));

async function openWith(page: Page, path: string, registry: Registry): Promise<void> {
  await page.route((url) => url.pathname === path, (route) => route.fulfill({ path: fallback }));
  await page.route('**/data/registry.json', (route) => route.fulfill({ json: registry }));
  await page.goto(path);
}

const quietRegistry: Registry = { ...staleRegistry, unavailable: [] };

test('lists a city whose source could not be read instead of dropping it', async ({ page }) => {
  // Nothing counted anywhere and one feed unreadable for two days: the table used to say
  // there was nothing to report, with Niš simply missing from it.
  await openWith(page, '/', staleRegistry);

  await expect(page.getByRole('status').filter({ hasText: 'Podaci iz izvora Naissus Niš nisu osveženi.' })).toBeVisible();
  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'Niš', exact: true }) });
  await expect(row).toContainText('?');
  await expect(row).toContainText('Podaci nisu potvrđeni');
  await expect(page.getByText('Nema prijavljenih isključenja danas.')).toBeHidden();
  await expectNoHorizontalScroll(page);
});

test('says the homepage data is stale rather than that nothing is happening', async ({ page }) => {
  await openWith(page, '/en/', { ...quietRegistry, generatedAt: '2026-06-10T09:00:00Z' });

  await expect(page.getByRole('status').filter({ hasText: 'Data has not been refreshed.' })).toBeVisible();
  await expect(page.getByText('No outages reported today.')).toBeHidden();
  await expect(page.getByText('Data not verified')).toBeVisible();
});

test('stops counting yesterday once the day has turned in Belgrade', async ({ page }) => {
  // 01:30 in Belgrade, before the first collection of the day: the summary was written
  // the evening before and still began then.
  await page.clock.setFixedTime(new Date('2026-06-12T23:30:00Z'));
  const pirot = { id: 'pirot', nameCyrillic: 'Пирот', nameLatin: 'Pirot', branchCyrillic: 'Пирот' };
  await openWith(page, '/', {
    ...quietRegistry,
    generatedAt: '2026-06-12T18:00:00Z',
    cities: [nis, pirot],
    summary: {
      date: '2026-06-12', electricityOutages: 4, waterOutages: 0,
      affected: [
        {
          id: 'nis', nameCyrillic: 'Ниш', electricityOutages: 3, waterOutages: 0,
          days: { '2026-06-12': [2, 0], '2026-06-13': [1, 0] }
        },
        {
          id: 'pirot', nameCyrillic: 'Пирот', electricityOutages: 1, waterOutages: 0,
          days: { '2026-06-12': [1, 0] }
        }
      ]
    }
  });

  const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: 'Niš', exact: true }) });
  await expect(row).toContainText('1');
  await expect(page.getByRole('row').filter({ hasText: 'Pirot' })).toHaveCount(0);
  await expect(row).not.toContainText('3');
});

test('reads the registry again when a tab left open navigates', async ({ page }) => {
  // A home-screen app can stay open for days. The registry it opened with said every
  // source was fine; by the time the reader moves to a city, one has stopped answering.
  // The prerendered page carries its registry inline, so the clock starts after the build.
  const opened = Date.now();
  const later: Registry = {
    ...quietRegistry,
    generatedAt: new Date(opened).toISOString(),
    unavailable: [{
      providerId: 'jkp-naissus-nis', utility: 'water', cityIds: ['nis'],
      lastReadAt: new Date(opened).toISOString(), unavailableSince: new Date(opened).toISOString()
    }]
  };
  let reads = 0;
  await page.clock.setFixedTime(opened);
  await page.route('**/data/registry.json', (route) => {
    reads += 1;
    return route.fulfill({ json: later });
  });
  await page.route('**/data/cities/nis.json', (route) => route.fulfill({ json: { ...schedule, outages: [] } }));
  await page.goto('/');
  await hydrated(page);

  await page.clock.setFixedTime(opened + 11 * 60 * 1000);
  await page.getByRole('combobox').fill('Niš');
  await page.getByRole('option', { name: 'Niš', exact: true }).tap();

  await expect(page).toHaveURL(/\/nis\/$/);
  // Waited for, and first: when the committed dataset already had Niš unconfirmed, the words
  // below stood there before the registry was read again.
  await expect.poll(() => reads).toBe(1);
  await expect(page.getByRole('button', { name: /^Voda/i })).toContainText('Podaci nisu potvrđeni');
});

const kragujevac: CityDataset['city'] = {
  id: 'kragujevac', nameCyrillic: 'Крагујевац', nameLatin: 'Kragujevac', branchCyrillic: 'Крагујевац'
};
const streetPath = '/kragujevac/ulica/djenerala-kovacevica/';
const onStreet = {
  ...outage, utility: 'electricity' as const, areaLabel: 'Крагујевац',
  streets: ['Ђенерала Ковачевића 12'], sourceUrl: 'https://example.test/power'
};
const streetSchedule: CityDataset = {
  city: kragujevac,
  history: [],
  outages: [
    { ...onStreet, id: 'past', date: '2026-06-10', time: { start: '07:00', end: '09:00' } },
    { ...onStreet, id: 'today', date: '2026-06-12', time: { start: '11:00', end: '12:30' } }
  ]
};
const streetRegistry: Registry = { ...quietRegistry, cities: [nis, kragujevac] };

test('dates the outages on a street and keeps the past ones behind a toggle', async ({ page }) => {
  await page.route('**/data/cities/kragujevac.json', (route) => route.fulfill({ json: streetSchedule }));
  await openWith(page, streetPath, streetRegistry);

  await expect(page.getByRole('heading', { name: 'Đenerala Kovačevića', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: /danas/i })).toBeVisible();
  await expect(page.getByText(/11:00\s*–\s*12:30/)).toBeVisible();
  await expect(page.getByText(/07:00\s*–\s*09:00/)).toBeHidden();

  const toggle = page.getByRole('button', { name: /nedavna isključenja/i });
  await expect(toggle).toContainText('1');
  await toggle.tap();
  await expect(page.getByText(/07:00\s*–\s*09:00/)).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('does not call a street quiet when its city has a source that could not be read', async ({ page }) => {
  await page.route('**/data/cities/kragujevac.json', (route) =>
    route.fulfill({ json: { ...streetSchedule, outages: [streetSchedule.outages[0]] } }));
  await openWith(page, streetPath, {
    ...streetRegistry,
    providers: [{
      id: 'eps-distribucija', utility: 'electricity', nameCyrillic: 'ЕПС Дистрибуција',
      phone: '0800 360 300', url: 'https://elektrodistribucija.rs/', coverage: 'national'
    }],
    unavailable: [{
      providerId: 'eps-distribucija', utility: 'electricity', cityIds: ['kragujevac'],
      lastReadAt: '2026-06-09T07:15:00Z', unavailableSince: '2026-06-09T08:00:00Z'
    }]
  });

  await expect(page.getByRole('status').filter({ hasText: 'Podaci iz izvora EPS Distribucija nisu osveženi.' })).toBeVisible();
  await expect(page.getByText(/Podaci nisu potvrđeni\./)).toBeVisible();
  await expect(page.getByText('Nijedna najava za danas i naredne dane ne pominje ovu ulicu.')).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('offers the street of the city being read before the same name elsewhere', async ({ page }) => {
  await page.route('**/data/cities/zemun.json', (route) => route.fulfill({
    json: { city: { id: 'zemun', nameCyrillic: 'Земун', nameLatin: 'Zemun', branchCyrillic: 'Београд' }, outages: [], history: [] }
  }));
  await page.goto('/zemun/');
  await hydrated(page);
  await page.getByRole('combobox').fill('Njegoševa');

  await page.getByRole('option', { name: /Njegoševa\s+Zemun/ }).tap();
  await expect(page).toHaveURL(/\/zemun\/ulica\/njegoseva\/$/);
});
