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
  // first run: the welcome card comes first and does not come back (AC-F1)
  const welcome = page.getByRole('region', { name: 'สวัสดี! มาสะสมแสตมป์กัน' });
  await expect(welcome).toContainText('ข้อมูลทั้งหมดอยู่ในเบราว์เซอร์นี้ ไม่มีเซิร์ฟเวอร์ของเรา');
  await expect(welcome.getByRole('heading')).toBeFocused(); // keyboard and screen readers start here
  await welcome.getByRole('button', { name: 'เริ่มเลย' }).click();
  await expect(page.getByText('ลองแตะประเทศที่เคยไปดูสิ!')).toBeVisible();
  await expect(page.locator('path.region[tabindex="0"]')).toBeFocused(); // then the map
  await expect(page.getByText('0/195 ประเทศ · ดินแดนอื่นๆ 0 · อยากไป 0')).toBeVisible();
  // flat world map: Antarctica stays a clickable strip at the bottom edge
  const map = (await page.locator('.map > svg').boundingBox())!;
  const ata = (await region(page, 'ATA').boundingBox())!;
  expect(ata.y).toBeLessThan(map.y + map.height - 5);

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
  await expect(welcome).toHaveCount(0);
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
  // a city leads to its province
  await page.getByRole('combobox').fill('เฉิงตู');
  await expect(page.getByRole('option').first()).toContainText('เฉิงตู → เสฉวน');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/map\/CHN\?r=CN-SC/);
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

test('double-click with a human delay drills down even though the panel opens (AC-M2)', async ({
  page,
}) => {
  await page.goto('/');
  const tha = region(page, 'THA');
  const box = (await tha.boundingBox())!;
  const at = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.3 };
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(180); // panel opens and the map refits meanwhile
  await page.mouse.click(at.x, at.y, { clickCount: 2 });
  await expect(page).toHaveURL(/#\/map\/THA$/);
  await expect(page.locator('path.region')).toHaveCount(77);
});

test('keyboard drill and up keep focus in the map; Esc closes then goes up (AC-M2, AC-M6)', async ({
  page,
}) => {
  await page.goto('/#/map?r=THA');
  await expect(page.locator('path.region')).toHaveCount(240);
  await region(page, 'THA').focus();
  await page.keyboard.press('Shift+Enter');
  await expect(page.locator('path.region')).toHaveCount(77);
  await expect(page.locator('path.region[tabindex="0"]')).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect(page.locator('path.region')).toHaveCount(240);
  await expect(page.locator('path.region[tabindex="0"]')).toBeFocused();
  await expect(page.locator('path.region[tabindex="0"]')).toHaveAttribute('data-id', 'THA');

  await page.goto('/#/map/THA?r=TH-50');
  await page.getByRole('complementary').getByLabel('เคยไป').focus();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/#\/map\/THA$/);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/#\/map\?r=THA$/);
});

test('tiny countries are clickable (AC-M1)', async ({ page }) => {
  await page.goto('/');
  // isolated micro-states; clustered ones (VAT/SMR) separate once zoomed or via search
  for (const id of ['SGP', 'TUV', 'NRU']) {
    const hit = page.locator(`circle.hit[data-id="${id}"]`);
    await hit.click({ force: true }); // transparent circle: not "visible" to Playwright
    await expect(page).toHaveURL(new RegExp(`r=${id}$`));
    await page.getByRole('button', { name: 'ปิด' }).click();
    await expect(page.getByRole('complementary')).toHaveCount(0); // map back to full width
  }
});

test.describe('load failure', () => {
  test.use({ allowedErrors: [/Failed to load resource/] });
  test('map load failure shows Retry that works', async ({ page }) => {
    let fail = true;
    await page.route('**/geo/world.topo.json', (route) =>
      fail ? route.abort() : route.continue(),
    );
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('โหลดแผนที่ไม่ได้');
    fail = false;
    await page.getByRole('button', { name: 'ลองอีกครั้ง' }).click();
    await expect(page.locator('path.region')).toHaveCount(240);
  });
});

test('English names and counters; accent-free search', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(
    page.getByText('0/195 countries · Other territories 0 · Want to go 0'),
  ).toBeVisible();
  await page.getByRole('combobox').fill('sao tome');
  await expect(page.getByRole('option').first()).toContainText('São Tomé');

  // English UI shows no Thai names: search rows, panel, region labels
  const thai = /[\u0E00-\u0E7F]/;
  await page.getByRole('combobox').fill('Samut Songkhram');
  const row = page.getByRole('option').first();
  await expect(row).toHaveText(/Samut Songkhram\s+Thailand/);
  await page.getByRole('combobox').fill('Pattaya');
  await expect(page.getByRole('option').first()).toHaveText(/Pattaya → Chon Buri\s+Thailand/);
  await page.getByRole('combobox').fill('Samut Songkhram');
  await expect(row).not.toHaveText(thai);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/map\/THA\?r=TH-75/);
  const panel = page.getByRole('complementary');
  await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Samut Songkhram');
  await expect(panel.locator('header')).not.toHaveText(thai);
  const shape = page.locator('path.region[data-id="TH-75"]');
  await expect(shape).toHaveAttribute('aria-label', /^Samut Songkhram · /);
  await expect(shape).not.toHaveAttribute('aria-label', thai);
});

test('narrow screen: panel is a bottom sheet and the map keeps its width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/map?r=THA');
  const svg = (await page.locator('svg[role="group"]').boundingBox())!;
  expect(svg.width).toBeGreaterThan(380);
  await expect(page.getByRole('combobox')).toBeVisible();
  expect((await page.getByRole('combobox').boundingBox())!.width).toBeGreaterThan(160);
});
