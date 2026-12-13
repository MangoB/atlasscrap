import { expect, test } from './fixtures';

// Frame times while an action runs (rAF timestamps).
async function framesDuring(page: import('@playwright/test').Page, action: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __on: boolean };
    w.__frames = [];
    w.__on = true;
    const f = (t: number) => {
      w.__frames.push(t);
      if (w.__on) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await action();
  return page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __on: boolean };
    w.__on = false;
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
  await inset.locator('path.copy[data-id="TH-12"]').click();
  await expect(page).toHaveURL(/r=TH-12$/);
  await page.getByRole('complementary').getByLabel('เคยไป').check();
  await expect(inset.locator('path.copy[data-id="TH-12"]')).toHaveClass(/visited/);
  // counted once: tab order and the counter use the real paths only
  await expect(page.locator('path.region[role="button"]')).toHaveCount(77);
  await expect(page.getByText(/^1\/77 จังหวัด/)).toBeVisible();
});
