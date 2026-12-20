import { expect, test } from './fixtures';
import { seedTrips } from './seed';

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
  await expect(years.locator('option')).toHaveText(['ทุกปี', '2024', '2023', '2022']);
  await years.selectOption('2024');
  await expect(page.getByText('2/195 ประเทศ · ดินแดนอื่นๆ 0 · อยากไป 0')).toBeVisible();
  await expect(region(page, 'JPN')).toHaveClass(/visited/);
  await expect(region(page, 'KOR')).toHaveClass(/visited/); // a new-year trip counts in both years
  await expect(region(page, 'THA')).toHaveClass(/none/);
  await expect(region(page, 'FRA')).toHaveClass(/none/); // hand-set, no trip
  await expect(region(page, 'ITA')).toHaveClass(/none/);
  await expect(page.getByText('อีก 1 ที่ที่ติ๊กเองไม่มีทริป แสดงเฉพาะ "ทุกปี"')).toBeVisible();

  // the filter stays while moving around, and the panel still shows the real status
  await page.goto('/#/map?r=FRA');
  await expect(page.getByRole('complementary').getByRole('radio', { name: /เคยไป/ })).toBeChecked();
  await page.getByRole('button', { name: 'ทุกปี' }).click();
  await expect(years).toHaveValue('');
  await expect(page.getByText('4/195 ประเทศ · ดินแดนอื่นๆ 0 · อยากไป 1')).toBeVisible();
});
