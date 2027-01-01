import { expect, test } from './fixtures';
import { seedMasks } from './masks';

type Page = import('@playwright/test').Page;

// Frame times and long tasks while an action runs.
async function measure(page: Page, action: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __perfOn: boolean; __long: number[] };
    w.__frames = [];
    w.__long = [];
    w.__perfOn = true;
    new PerformanceObserver((l) =>
      l.getEntries().forEach((e) => w.__long.push(e.duration)),
    ).observe({ type: 'longtask', buffered: false });
    const f = (t: number) => {
      w.__frames.push(t);
      if (w.__perfOn) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await action();
  return page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __perfOn: boolean; __long: number[] };
    w.__perfOn = false;
    const d = w.__frames.slice(1).map((t, i) => t - w.__frames[i]);
    d.sort((a, b) => a - b);
    return {
      p95: d[Math.floor(d.length * 0.95)],
      n: d.length,
      longest: Math.max(0, ...w.__long),
    };
  });
}

async function panAndZoom(page: Page) {
  const box = (await page.locator('svg[role="group"]').boundingBox())!;
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(c.x, c.y);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
  await page.mouse.down();
  for (let i = 1; i <= 30; i++) await page.mouse.move(c.x + i * 6, c.y + i * 3);
  await page.mouse.up();
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 200);
}

// Live blob URLs: counted from the page's own create/revoke calls.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const live = new Set<string>();
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (o: Blob | MediaSource) => {
      const u = create(o);
      live.add(u);
      return u;
    };
    URL.revokeObjectURL = (u: string) => {
      live.delete(u);
      revoke(u);
    };
    (window as unknown as { __urls: () => number }).__urls = () => live.size;
  });
});

const urls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __urls: () => number }).__urls());
const heap = (page: Page) =>
  page.evaluate(
    () => (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize,
  );

test('77 and 31 photos: smooth pan/zoom, steady URLs and heap over 10 drills (AC-K15, AC-K14)', async ({
  page,
}) => {
  test.slow();
  await page.goto('/#/map/CHN');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await expect(page.locator('path.region')).toHaveCount(31);
  const chn = await page.locator('path.region').evaluateAll((ps) => ps.map((p) => p.dataset.id!));
  await page.goto('/#/map/THA');
  await expect(page.locator('path.region')).toHaveCount(77);
  const tha = await page.locator('path.region').evaluateAll((ps) => ps.map((p) => p.dataset.id!));
  const heap0 = await heap(page);
  await seedMasks(page, [...tha, ...chn]);
  await page.reload();
  await expect(page.locator('.masks image')).toHaveCount(77 + 6);

  const tStats = await measure(page, () => panAndZoom(page));
  console.log('THA pan/zoom', tStats);
  expect(tStats.n).toBeGreaterThan(30);
  expect(tStats.p95).toBeLessThan(20);
  expect(tStats.longest).toBeLessThan(200);

  // 10 drills out and back in: the number of live object URLs and the heap stay steady
  const explore = page.getByRole('button', { name: /สำรวจจังหวัด/ });
  const drill = async () => {
    await page.locator('path.region[tabindex="0"]').focus();
    await page.keyboard.press('Backspace');
    await expect(page.locator('path.region')).toHaveCount(240);
    await explore.click();
    await expect(page.locator('path.region')).toHaveCount(77);
    await expect(page.locator('.masks image')).toHaveCount(77 + 6);
  };
  const drillStats = await measure(page, drill);
  console.log('drill with photos', drillStats);
  expect(drillStats.p95).toBeLessThan(20);
  const after1 = await urls(page);
  for (let i = 0; i < 9; i++) await drill();
  expect(await urls(page)).toBe(after1);
  const grown = (await heap(page)) - heap0;
  console.log('live URLs', after1, 'heap growth MB', Math.round(grown / 2 ** 20));
  expect(grown).toBeLessThan(250 * 2 ** 20);

  await page.goto('/#/map/CHN');
  await expect(page.locator('.masks image')).toHaveCount(31, { timeout: 10_000 });
  const cStats = await measure(page, () => panAndZoom(page));
  console.log('CHN pan/zoom', cStats);
  expect(cStats.p95).toBeLessThan(20);
  expect(cStats.longest).toBeLessThan(200);
});

// its own page: measure() stacks a second frame loop when called twice in a row, which hides slow frames
for (const step of ['choosing', 'moving'])
  test(`${step} a place with a photo stays smooth with 77 photos`, async ({ page }) => {
    await page.goto('/#/map/THA');
    await page.getByRole('button', { name: 'เริ่มเลย' }).click();
    await expect(page.locator('path.region')).toHaveCount(77);
    const tha = await page.locator('path.region').evaluateAll((ps) => ps.map((p) => p.dataset.id!));
    await seedMasks(page, tha);
    await page.reload();
    await expect(page.locator('.masks image')).toHaveCount(77 + 6);
    await page.evaluate((r) => (location.hash = `#/map/THA?r=${r}`), tha[0]);
    await expect(page.locator('.lift image[href]')).toHaveCount(1);
    const stats = await measure(page, async () => {
      if (step === 'moving') return panAndZoom(page);
      for (const id of tha.slice(1, 13)) {
        await page.evaluate((r) => (location.hash = `#/map/THA?r=${r}`), id);
        await expect(page.locator(`path.region.selected[data-id="${id}"]`)).toHaveCount(1);
        await expect(page.locator('.lift image[href]')).toHaveCount(1);
      }
    });
    console.log(`THA ${step}`, stats);
    expect(stats.p95).toBeLessThan(20);
    expect(stats.longest).toBeLessThan(100);
  });
