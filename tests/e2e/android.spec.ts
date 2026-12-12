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

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(now);
});

for (const query of ['Niš', 'Ниш']) {
  test(`finds Niš from ${query} and switches utility schedules by touch`, async ({ page }) => {
    await page.route('**/data/cities/nis.json', (route) => route.fulfill({ json: schedule }));
    await page.goto('/');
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
