import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { seedTrips } from './seed';

// @axe-core/playwright is typed against its own playwright-core copy; the runtime Page is the same
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

const region = (page: import('@playwright/test').Page, id: string) =>
  page.locator(`.stage path.region[data-id="${id}"]`);

test('year filter: the map and counter show only places of that year', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('path.region')).toHaveCount(240);
  await seedTrips(
    page,
    [
      { startDate: '2024-03', regionIds: ['JPN'] },
      { startDate: '2023-12-30', endDate: '2024-01-02', regionIds: ['KOR'], companions: ['Mint'] },
      { startDate: '2022', regionIds: ['TH-50'] },
    ],
    [
      ['FRA', 'visited'],
      ['ITA', 'want'],
    ],
  );
  await page.reload();
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await expect(page.getByText('4/195 ประเทศ · ดินแดนอื่นๆ 0 · อยากไป 1')).toBeVisible();

  const years = page.getByRole('combobox', { name: 'กรองตามปี' });
  const now = String(new Date().getFullYear()); // FRA was marked by hand today
  await expect(years.locator('option')).toHaveText(['ทุกปี', now, '2024', '2023', '2022']);
  await years.selectOption('2024');
  await expect(page.getByText('2/195 ประเทศ · ดินแดนอื่นๆ 0 · อยากไป 1')).toBeVisible(); // want has no year
  await expect(region(page, 'JPN')).toHaveClass(/visited/);
  await expect(region(page, 'KOR')).toHaveClass(/visited/); // a new-year trip counts in both years
  await expect(region(page, 'THA')).toHaveClass(/none/);
  await expect(region(page, 'FRA')).toHaveClass(/none/); // marked by hand this year, no trip
  await expect(region(page, 'ITA')).toHaveClass(/none/);
  await years.selectOption(now);
  await expect(region(page, 'FRA')).toHaveClass(/visited/); // no trip: counts in the year it was marked
  await expect(region(page, 'JPN')).toHaveClass(/none/);

  // the filter stays while moving around, and the panel still shows the real status
  await page.goto('/#/map?r=FRA');
  await expect(page.getByRole('complementary').getByRole('radio', { name: /เคยไป/ })).toBeChecked();
  await years.selectOption('');
  await expect(page.getByText('4/195 ประเทศ · ดินแดนอื่นๆ 0 · อยากไป 1')).toBeVisible();
});

test('stats page: tiles, buddies, top places, timeline, filter to the map', async ({ page }) => {
  await page.goto('/#/stats');
  await expect(page.getByText('ยังไม่มีอะไรในสมุดเลย')).toBeVisible();
  await seedTrips(
    page,
    [
      {
        startDate: '2024-03-02',
        endDate: '2024-03-05',
        regionIds: ['JPN'],
        companions: ['Mint'],
        title: 'ญี่ปุ่นกับแก๊ง',
      },
      { startDate: '2023', regionIds: ['TH-50', 'TH-57'], companions: ['Mint', 'Ploy'] },
      { startDate: '2022-11', regionIds: ['TH-50'] },
    ],
    [['ITA', 'want']],
  );
  await page.reload();
  const tiles = page.locator('.tiles');
  await expect(tiles.locator('.world .num')).toHaveText('2/195');
  await expect(tiles.locator('[data-tile=THA] .num')).toHaveText('2/77');
  await expect(tiles.locator('.want .num')).toHaveText('1');
  const buddies = page.getByRole('region', { name: 'แก๊งร่วมทาง' });
  await expect(buddies.getByRole('listitem').first()).toContainText('Mint');
  await expect(buddies.getByRole('listitem').first()).toContainText('2 ทริป');
  await expect(buddies).toContainText('ไปคนเดียว 1 ทริป');
  await expect(page.getByRole('region', { name: 'ไปบ่อยสุด' })).toContainText('เชียงใหม่');

  await page.getByRole('button', { name: '2024', exact: true }).click();
  await expect(tiles.locator('.world .num')).toHaveText('1/195');
  await expect(tiles.locator('[data-tile=THA] .num')).toHaveText('0/77');
  await page.getByRole('button', { name: 'ทุกปี' }).click();

  await page.getByRole('tab', { name: 'ไทม์ไลน์' }).click();
  await expect(page).toHaveURL(/#\/stats\?tab=timeline$/);
  await expect(page.locator('.year h2')).toHaveText([/2024.*1 ทริป · ที่ใหม่ 1 แห่ง/, /2023/, /2022/]);
  await expect(page.getByRole('link', { name: /^ญี่ปุ่นกับแก๊ง/ })).toContainText(
    '2 มี.ค. 2024 – 5 มี.ค. 2024',
  );

  await page.getByRole('tab', { name: 'ภาพรวม' }).click();
  await page.getByRole('button', { name: 'ดู Mint บนแผนที่' }).click();
  await expect(page).toHaveURL(/#\/map$/);
  await expect(page.getByRole('button', { name: 'ล้างตัวกรอง ไปกับ Mint' })).toBeVisible();
  await expect(page.getByText('2/195 ประเทศ')).toBeVisible(); // JPN + THA (Chiang Mai, Chiang Rai)
});

test('stats page has no serious accessibility violations', async ({ page }) => {
  await seedTripsAndOpen(page);
  for (const tab of ['overview', 'timeline']) {
    await page.goto(`/#/stats?tab=${tab}`);
    await expect(page.getByRole('tabpanel')).toBeVisible();
    const r = await new AxeBuilder({ page: page as unknown as AxePage }).analyze();
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual(
      [],
    );
  }
});

async function seedTripsAndOpen(page: import('@playwright/test').Page) {
  await page.goto('/#/stats');
  await seedTrips(page, [{ startDate: '2024', regionIds: ['JPN', 'TH-50'], companions: ['Mint'] }]);
  await page.reload();
}

test('badges: a toast for a new stamp once; earlier data stays quiet; the stamp book', async ({
  page,
}) => {
  await page.goto('/');
  // first visit: sample stamps to try, then a hint bubble and empty stamp slots until the first mark
  await page
    .getByRole('group', { name: 'ลองปั๊มแสตมป์' })
    .getByRole('button', { name: 'เคยอยู่' })
    .click();
  await expect(page.locator('.welcome .stamp.lived')).toBeVisible();
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  const hint = page.getByText('ลองแตะประเทศที่เคยไปดูสิ!');
  const slots = page.getByRole('link', { name: 'แสตมป์ดวงแรกรออยู่' });
  await expect(hint).toBeVisible();
  await expect(slots).toBeVisible();
  await page.goto('/#/map?r=JPN');
  await page.getByRole('complementary').getByRole('radio', { name: /เคยไป/ }).check();
  const toast = page.locator('.toast', { hasText: 'ได้ตราใหม่! นักบินโลก (ทองแดง)' });
  await expect(toast).toBeVisible();
  await expect(hint).toHaveCount(0);
  await expect(slots).toHaveCount(0);
  // a dot on Stats until the stamp book is opened
  const statsNew = page.getByRole('link', { name: 'สถิติและแสตมป์ (มีตราใหม่)' });
  await expect(statsNew).toBeVisible();
  await statsNew.click();
  await expect(page.getByRole('tab', { name: 'สมุดแสตมป์' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByRole('link', { name: 'สถิติและแสตมป์', exact: true })).toBeVisible();
  await page.goto('/#/map?r=JPN');
  await expect(toast.locator('.mascot, svg').first()).toBeVisible();
  await page.reload();
  await expect(page.locator('path.region')).toHaveCount(240);
  await page.waitForTimeout(500);
  await expect(page.locator('.toast', { hasText: 'ได้ตราใหม่' })).toHaveCount(0);

  // data that arrives without the user's action (as after an import) is recorded quietly
  await seedTrips(page, [{ startDate: '2024', regionIds: ['KOR'] }]);
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open('atlasscrap');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ key: 'dataImportedAt', value: Date.now() + 1000 });
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  });
  await page.reload();
  await page.waitForTimeout(500);
  await expect(page.locator('.toast', { hasText: 'ได้ตรา' })).toHaveCount(0);

  await page.getByRole('link', { name: 'สถิติและแสตมป์' }).click();
  await page.getByRole('tab', { name: 'สมุดแสตมป์' }).click();
  await expect(page.getByText('2/16 ตรา · ถ้วยทอง 0')).toBeVisible();
  await page.getByRole('button', { name: 'นักบินโลก, ทองแดง, 2/10' }).click();
  const dialog = page.getByRole('dialog', { name: 'นักบินโลก' });
  await expect(dialog).toContainText('ไปมาแล้ว 10 ประเทศ');
  await expect(dialog).toContainText(`ได้เมื่อ ${new Date().getDate()} `); // announced above, in this test
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'ตราลับ, ยังไม่ได้' })).toBeVisible();
});
