import AxeBuilder from '@axe-core/playwright';
import { devices } from '@playwright/test';
import { expect, test } from './fixtures';
import { seedTrips } from './seed';

// @axe-core/playwright is typed against its own playwright-core copy; the runtime Page is the same
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
type Page = import('@playwright/test').Page;

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 13'];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

async function start(page: Page, hash: string, regions: Array<[string, string]> = []) {
  await page.goto('/#/map');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  if (regions.length) await seedTrips(page, [], regions);
  await page.goto(`/${hash}`);
  await page.reload();
}
const box = async (page: Page, selector: string) => (await page.locator(selector).boundingBox())!;
const middle = async (page: Page, id: string) => {
  const b = await box(page, `path.region[data-id="${id}"]`);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const scale = (page: Page) =>
  page
    .locator('.map svg > g')
    .evaluate((g) => (g as SVGGElement).transform.baseVal.consolidate()?.matrix.a ?? 1);

for (const [name, size] of [
  ['phone', { width: 390, height: 664 }],
  ['small phone', { width: 320, height: 568 }],
] as const) {
  test(`${name}: nothing covers the map, the page never scrolls sideways`, async ({ page }) => {
    await page.setViewportSize(size);
    await start(page, '#/map/THA', [['TH-50', 'visited']]);
    await expect(page.locator('path.region')).toHaveCount(77);
    const legend = await box(page, '.legend');
    const map = await box(page, '.map');
    expect(map.y + map.height).toBeLessThanOrEqual(legend.y + 1);
    // the southernmost province with the panel open
    await page.goto('/#/map/THA?r=TH-95');
    const panel = page.getByRole('complementary');
    await expect(panel).toBeVisible();
    const yala = await box(page, 'path.region[data-id="TH-95"]');
    const sheet = (await panel.boundingBox())!;
    expect(yala.y + yala.height).toBeLessThanOrEqual(sheet.y);
    for (const s of ['เคยไป', 'เคยอยู่', 'อยากไป', 'ไม่มี'])
      await expect(panel.getByRole('radio', { name: s })).toBeInViewport({ ratio: 1 });
    for (const h of ['#/map/THA', '#/map/THA?r=TH-50', '#/trip/new', '#/stats', '#/settings']) {
      await page.goto(`/${h}`);
      await page.waitForTimeout(200);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(over, h).toBeLessThanOrEqual(0);
    }
  });
}

test('tap selects without a tooltip; two real taps drill in, on the map and in a trip', async ({
  page,
}) => {
  await start(page, '#/map');
  await expect(page.locator('path.region')).toHaveCount(240);
  let p = await middle(page, 'CHN');
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.getByRole('heading', { name: 'จีน' })).toBeVisible();
  await expect(page.locator('.tip')).toHaveCount(0);
  await page.getByRole('button', { name: 'ปิด' }).click();
  await page.waitForTimeout(500);

  p = await middle(page, 'CHN');
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(120); // the panel has opened and the map has moved by now
  await page.touchscreen.tap(p.x + 3, p.y + 3);
  await expect(page).toHaveURL(/#\/map\/CHN$/);
  await expect(page.locator('path.region')).toHaveCount(31);

  await page.goto('/#/trip/new');
  await expect(page.locator('path.region')).toHaveCount(240);
  p = await middle(page, 'CHN');
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(p.x, p.y);
  await expect(page.locator('path.region')).toHaveCount(31);
});

test('two slow taps on neighbours select twice, they do not drill', async ({ page }) => {
  await start(page, '#/map');
  await expect(page.locator('path.region')).toHaveCount(240);
  const p = await middle(page, 'CHN');
  await page.touchscreen.tap(p.x, p.y);
  await page.waitForTimeout(500);
  const q = await middle(page, 'CHN');
  await page.touchscreen.tap(q.x, q.y);
  await page.waitForTimeout(900);
  await expect(page).toHaveURL(/#\/map\?r=CHN$/);
});

test('the panel expands, collapses and closes; focus goes back to the map', async ({ page }) => {
  await start(page, '#/map/THA?r=TH-50');
  const panel = page.getByRole('complementary');
  const expand = panel.getByRole('button', { name: 'ขยายแผง' });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  const low = (await panel.boundingBox())!.height;
  await expand.click();
  await expect(expand).toHaveAttribute('aria-expanded', 'true');
  expect((await panel.boundingBox())!.height).toBeGreaterThan(low + 80);
  expect((await box(page, '.map')).height).toBeGreaterThanOrEqual(155);
  await panel.getByRole('button', { name: 'ปิด' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('path.region[data-id="TH-50"]')).toBeFocused();
});

test('pinch zooms the map; the buttons do the same without a gesture', async ({ page }) => {
  await start(page, '#/map/THA');
  await expect(page.locator('path.region')).toHaveCount(77);
  const m = await box(page, '.map');
  const [cx, cy] = [m.x + m.width / 2, m.y + m.height / 2];
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', d: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd'
          ? []
          : [
              { x: cx - d, y: cy, id: 1 },
              { x: cx + d, y: cy, id: 2 },
            ],
    });
  await touch('touchStart', 30);
  for (const d of [45, 60, 75, 90]) await touch('touchMove', d);
  await touch('touchEnd', 0);
  await expect.poll(() => scale(page)).toBeGreaterThan(2);
  const zoomed = await scale(page);
  await page.getByRole('button', { name: 'ซูมออก' }).click();
  await expect.poll(() => scale(page)).toBeLessThan(zoomed / 1.4);
  await page.getByRole('button', { name: 'ซูมเข้า' }).click();
  await expect.poll(() => scale(page)).toBeGreaterThan(zoomed / 1.1);
});

test('passport strip opens for the legend and share', async ({ page }) => {
  await start(page, '#/map/THA', [['TH-50', 'visited']]);
  await expect(page.locator('.legend .share')).toBeHidden();
  await page.getByRole('button', { name: 'รายละเอียดพาสปอร์ต' }).click();
  await expect(page.locator('.legend .share')).toBeVisible();
  await expect(page.locator('.legend').getByText('อยากไป', { exact: true })).toBeVisible();
});

test('no serious accessibility violations on a phone', async ({ page }) => {
  test.slow();
  await start(page, '#/map', [['TH-50', 'visited']]);
  for (const h of [
    '#/map',
    '#/map/THA?r=TH-50',
    '#/trip/new?regions=TH-50',
    '#/stats',
    '#/settings',
  ]) {
    await page.goto(`/${h}`);
    await page.waitForTimeout(600);
    const { violations } = await new AxeBuilder({ page: page as unknown as AxePage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      violations
        .filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))
        .map((v) => `${h} ${v.id}: ${v.nodes[0].target}`),
    ).toEqual([]);
  }
});

test.describe('desktop keyboard', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  test('+ and - zoom; a focused place outside the view is brought in', async ({ page }) => {
    await start(page, '#/map/THA');
    await expect(page.locator('path.region')).toHaveCount(77);
    await page.locator('path.region[tabindex="0"]').focus();
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('+');
      await page.waitForTimeout(260);
    }
    expect(await scale(page)).toBeGreaterThan(5);
    const m = await box(page, '.map');
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('ArrowRight');
      const b = (await page.locator('path.region:focus').boundingBox())!;
      const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
      expect(x > m.x && x < m.x + m.width && y > m.y && y < m.y + m.height).toBe(true);
      await expect(page.locator('.tip')).toBeVisible();
    }
    await page.keyboard.press('-');
    await expect.poll(() => scale(page)).toBeLessThan(10);
  });
});
