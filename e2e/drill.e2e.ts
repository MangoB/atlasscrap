import { expect, test } from './fixtures';

// Frame times while an action runs (rAF timestamps).
async function framesDuring(page: import('@playwright/test').Page, action: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __perfOn: boolean };
    w.__frames = [];
    w.__perfOn = true;
    const f = (t: number) => {
      w.__frames.push(t);
      if (w.__perfOn) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await action();
  return page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __perfOn: boolean };
    w.__perfOn = false;
    const d = w.__frames.slice(1).map((t, i) => t - w.__frames[i]);
    d.sort((a, b) => a - b);
    return { p95: d[Math.floor(d.length * 0.95)], max: d.at(-1)!, n: d.length };
  });
}

test('drill-down flies, morphs and stays smooth (AC-M2, AC-Q1)', async ({ page }) => {
  await page.goto('/#/map?r=THA');
  await expect(page.locator('path.region')).toHaveCount(240);
  const stats = await framesDuring(page, async () => {
    await page.getByRole('button', { name: /สำรวจจังหวัด/ }).click();
    await expect(page.locator('path.region')).toHaveCount(77);
    await expect(page.locator('svg.morphing')).toHaveCount(0);
  });
  console.log('drill frames', stats);
  expect(stats.n).toBeGreaterThan(30); // it animated
  expect(stats.p95).toBeLessThan(20);
  await expect(page).toHaveURL(/#\/map\/THA$/);

  await page.getByRole('link', { name: 'โลก' }).click(); // breadcrumb: no animation needed, but must work
  await expect(page.locator('path.region')).toHaveCount(240);
});

test('Backspace zooms back out to the world with the country selected', async ({ page }) => {
  await page.goto('/#/map/CHN');
  await expect(page.locator('path.region')).toHaveCount(31);
  await page.locator('path.region[tabindex="0"]').focus();
  await page.keyboard.press('Backspace');
  await expect(page.locator('path.region')).toHaveCount(240);
  await expect(page).toHaveURL(/#\/map\?r=CHN$/);
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('drill-down switches instantly', async ({ page }) => {
    await page.goto('/#/map?r=THA');
    await expect(page.locator('path.region')).toHaveCount(240);
    const t0 = Date.now();
    await page.getByRole('button', { name: /สำรวจจังหวัด/ }).click();
    await expect(page.locator('path.region')).toHaveCount(77);
    expect(Date.now() - t0).toBeLessThan(500);
    await expect(page.locator('svg.morphing')).toHaveCount(0);
  });
});

test('Bangkok inset: enlarged copies select the real province (§9 q5)', async ({ page }) => {
  await page.goto('/#/map/THA');
  const inset = page.locator('g.inset');
  await expect(inset).toContainText('กรุงเทพฯ และปริมณฑล');
  await expect(inset.locator('path.copy')).toHaveCount(6);
  // the first-run welcome card stays clear of the inset
  const card = (await page.locator('.welcome').boundingBox())!;
  const box = (await inset.boundingBox())!;
  expect(card.y + card.height).toBeLessThan(box.y);
  await inset.locator('path.copy[data-id="TH-12"]').click();
  await expect(page).toHaveURL(/r=TH-12$/);
  await page.getByRole('complementary').getByLabel('เคยไป').check();
  await expect(inset.locator('path.copy[data-id="TH-12"]')).toHaveClass(/visited/);
  // counted once: tab order and the counter use the real paths only
  await expect(page.locator('path.region[role="button"]')).toHaveCount(77);
  await expect(page.getByText(/^1\/77 จังหวัด/)).toBeVisible();
});

test('leaving during the flight wins over the drill, without errors', async ({ page }) => {
  await page.goto('/#/map?r=THA');
  await expect(page.locator('path.region')).toHaveCount(240);
  await page.getByRole('button', { name: /สำรวจจังหวัด/ }).click();
  await page.keyboard.press('Escape'); // closes the panel mid-flight
  await page.waitForTimeout(1200);
  await expect(page).toHaveURL(/#\/map$/);
  await expect(page.locator('path.region')).toHaveCount(240);

  // unmount the map mid-flight: the fixture fails on any page error
  await page.goto('/#/map?r=THA');
  await page.getByRole('button', { name: /สำรวจจังหวัด/ }).click();
  await page.evaluate(() => (location.hash = '#/settings'));
  await page.waitForTimeout(1200);
  await expect(page).toHaveURL(/#\/settings$/);
});

test('the morph is continuous when the side panel closes with it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/#/map?r=THA');
  await expect(page.locator('path.region')).toHaveCount(240);
  await page.evaluate(() => {
    const w = window as unknown as { __boxes: number[][]; __perfOn: boolean };
    w.__boxes = [];
    w.__perfOn = true;
    const f = () => {
      // screen box of Thailand: the country path before the switch, its provinces after
      const els = document.querySelectorAll<SVGPathElement>(
        'path.region[data-id="THA"], path.region[data-id^="TH-"]',
      );
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const el of els) {
        const r = el.getBoundingClientRect();
        [x0, y0, x1, y1] = [
          Math.min(x0, r.left),
          Math.min(y0, r.top),
          Math.max(x1, r.right),
          Math.max(y1, r.bottom),
        ];
      }
      if (els.length) w.__boxes.push([(x0 + x1) / 2, (y0 + y1) / 2]);
      if (w.__perfOn) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await page.getByRole('button', { name: /สำรวจจังหวัด/ }).click();
  await expect(page.locator('path.region')).toHaveCount(77);
  await expect(page.locator('svg.morphing')).toHaveCount(0);
  const jump = await page.evaluate(() => {
    const w = window as unknown as { __boxes: number[][]; __perfOn: boolean };
    w.__perfOn = false;
    const b = w.__boxes;
    let max = 0;
    for (let i = 1; i < b.length; i++)
      max = Math.max(max, Math.hypot(b[i][0] - b[i - 1][0], b[i][1] - b[i - 1][1]));
    return max;
  });
  console.log('largest frame-to-frame move of Thailand (px)', jump);
  expect(jump).toBeLessThan(60); // was ~170 px when the old fit used the widened stage
});
