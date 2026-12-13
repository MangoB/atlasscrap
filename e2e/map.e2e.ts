import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

// @axe-core/playwright is typed against its own playwright-core copy; the runtime Page is the same
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

const region = (page: import('@playwright/test').Page, id: string) =>
  page.locator(`path.region[data-id="${id}"]`);

test('world map: 240 areas, tooltip, select, status, counter, persists (AC-M1, AC-S1, AC-M4)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('path.region')).toHaveCount(240);
  await expect(page.getByText('คลิกประเทศเพื่อเริ่ม')).toBeVisible();
  await expect(page.getByText('0/195 ประเทศ · ดินแดนอื่นๆ 0 · อยากไป 0')).toBeVisible();

  await region(page, 'BRA').hover();
  await expect(page.locator('.tip')).toHaveText('บราซิล (Brazil) · ไม่มี');

  await region(page, 'BRA').click();
  await expect(page).toHaveURL(/#\/map\?r=BRA$/);
  const panel = page.getByRole('complementary');
  await expect(panel.getByRole('heading', { name: 'บราซิล' })).toBeVisible();
  await panel.getByLabel('เคยไป').check();
  await expect(region(page, 'BRA')).toHaveClass(/visited/);
  await expect(page.getByText('1/195 ประเทศ')).toBeVisible();

  await panel.getByRole('button', { name: 'ปิด' }).click();
  await expect(page).toHaveURL(/#\/map$/);
  await region(page, 'TWN').click();
  await page.getByRole('complementary').getByLabel('อยากไป').check();
  await expect(page.getByText('1/195 ประเทศ · ดินแดนอื่นๆ 0 · อยากไป 1')).toBeVisible();

  await page.reload();
  await expect(region(page, 'BRA')).toHaveClass(/visited/);
  await expect(region(page, 'TWN')).toHaveClass(/want/);

  await page.goBack(); // Back returns to the previous selection
  await expect(page).toHaveURL(/#\/map$/);
  await expect(page.getByRole('complementary')).toHaveCount(0);
});

test('search finds small countries and provinces in both languages (AC-M5)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('path.region')).toHaveCount(240);
  await page.keyboard.press('/');
  await expect(page.getByRole('combobox')).toBeFocused();
  await page.keyboard.type('วาติ');
  await expect(page.getByRole('option').first()).toContainText('วาติกัน');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/r=VAT/);

  await page.getByRole('combobox').fill('tuvalu');
  await page.getByRole('option', { name: /ตูวาลู/ }).click();
  await expect(page).toHaveURL(/r=TUV/);

  await page.getByRole('combobox').fill('Samut Songkhram');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/map\/THA\?r=TH-75/);
  await expect(page.locator('path.region')).toHaveCount(77);
});

test('keyboard: one tab stop, arrows move, number keys set status (AC-M6)', async ({ page }) => {
  await page.goto('/#/map/THA');
  await expect(page.locator('path.region')).toHaveCount(77);
  await expect(page.locator('path.region[tabindex="0"]')).toHaveCount(1);
  await page.locator('path.region[tabindex="0"]').focus();
  const first = await page.evaluate(() => (document.activeElement as SVGElement).dataset.id);
  await page.keyboard.press('ArrowRight');
  const second = await page.evaluate(() => (document.activeElement as SVGElement).dataset.id);
  expect(second).not.toBe(first);
  await expect(page.locator('path.region[tabindex="0"]')).toHaveAttribute('data-id', second!);
  await page.keyboard.press('1');
  await expect(region(page, second!)).toHaveClass(/visited/);
  await expect(page.getByText(/^1\/77 จังหวัด/)).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`r=${second}`));
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/#\/map\/THA$/);
});

test('country status comes from its provinces (AC-S2) and China opens directly (AC-M2)', async ({
  page,
}) => {
  await page.goto('/#/map/THA?r=TH-50');
  await page.getByRole('complementary').getByLabel('เคยอยู่').check();
  await page.getByRole('link', { name: 'โลก' }).click();
  await expect(page).toHaveURL(/#\/map\?r=THA$/);
  await expect(region(page, 'THA')).toHaveClass(/lived/);
  await expect(page.getByRole('complementary')).toContainText('แสดงเป็นเคยอยู่จาก 1 จังหวัด');
  await page.getByRole('button', { name: 'สำรวจจังหวัด (1/77)' }).click();
  await expect(page).toHaveURL(/#\/map\/THA$/);

  await page.goto('/#/map/CHN');
  await expect(page.locator('path.region')).toHaveCount(31);
  await expect(page.getByText(/^0\/31 มณฑล/)).toBeVisible();
});

test('map pages have no serious accessibility violations (AC-Q2)', async ({ page }) => {
  for (const url of ['/', '/#/map/THA?r=TH-50']) {
    await page.goto(url);
    await expect(page.locator('path.region').first()).toBeVisible();
    const { violations } = await new AxeBuilder({ page: page as unknown as AxePage }).analyze();
    expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
  }
});
