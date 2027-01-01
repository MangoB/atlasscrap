import { expect, test } from './fixtures';
import { seedMasks } from './masks';

type Page = import('@playwright/test').Page;

/** How far the lifted copy sits from the place, and its rim, in screen pixels. */
const lifted = (page: Page) =>
  page.evaluate(() => {
    const box = (q: string) => document.querySelector(q)!.getBoundingClientRect();
    const a = box('.lift .top');
    const b = box('path.region.selected');
    // the largest piece alone: far islands do not count
    const main = document.querySelector<SVGPathElement>('path.region.selected')!;
    const k = main.getScreenCTM()!.a;
    const probe = main.parentNode!.appendChild(main.cloneNode() as SVGPathElement);
    const pieces = main
      .getAttribute('d')!
      .split(/(?=M)/)
      .map((d) => {
        probe.setAttribute('d', d);
        return probe.getBBox();
      });
    probe.remove();
    const big = pieces.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
    const rim = getComputedStyle(document.querySelector('.rim')!).strokeWidth;
    return {
      x: b.left - a.left,
      y: b.top - a.top,
      rim: parseFloat(rim) / 2,
      short: Math.min(big.width, big.height) * k,
    };
  });
/** Opens a place and waits until the lifted copy is that one and has stopped moving. */
async function open(page: Page, hash: string) {
  await page.goto(`/#/map${hash}`); // selecting alone must be enough: no zoom follows
  const id = hash.split('r=')[1];
  await expect(page.locator(`path.region.selected[data-id="${id}"]`)).toHaveCount(1);
  await expect(page.locator('.lift')).toHaveCount(1);
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))),
  );
}

async function start(page: Page) {
  await page.goto('/#/map/THA');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await expect(page.locator('path.region')).toHaveCount(77);
}

test('the selected place lifts by the same amount on every map, window and zoom', async ({
  page,
}) => {
  await start(page);
  for (const [width, height] of [
    [1280, 800],
    [1920, 963],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    for (const at of ['?r=CAN', '/THA?r=TH-50', '/CHN?r=CN-SC', '/JPN?r=JP-01']) {
      await open(page, at);
      const { x, y, short } = await lifted(page);
      const want = Math.min(5, Math.max(2, short * 0.12));
      expect(Math.abs(x - want), `${width} ${at} x ${x}`).toBeLessThan(0.5);
      expect(Math.abs(y - want), `${width} ${at} y ${y}`).toBeLessThan(0.5);
      if (width > 390) expect(x, at).toBeGreaterThan(4.5);
    }
  }
});

test('a tiny province keeps its own colour in sight, and lifts fully once zoomed in', async ({
  page,
}) => {
  await start(page);
  for (const at of ['/JPN?r=JP-13', '/THA?r=TH-75', '/THA?r=TH-74', '/THA?r=TH-83']) {
    await open(page, at);
    const { x, rim, short } = await lifted(page);
    expect(short).toBeLessThan(40);
    expect(x).toBeLessThan(Math.max(2, short * 0.12) + 0.1);
    expect(rim).toBeLessThan(Math.max(2, short * 0.12) + 0.1);
  }
  const plus = page.getByRole('button', { name: 'ซูมเข้า' });
  await expect(async () => {
    await plus.click();
    await expect(page.locator('svg[role=group] > g')).toHaveAttribute('transform', /scale\(40/, {
      timeout: 250,
    });
  }).toPass();
  const { x, rim } = await lifted(page);
  expect(Math.abs(x - 5)).toBeLessThan(0.5);
  expect(rim).toBeCloseTo(5.5, 1);
});

test('the lifted copy follows the display mode and never catches the pointer', async ({ page }) => {
  await start(page);
  await seedMasks(page, ['TH-50']);
  await page.goto('/#/map/THA?r=TH-50');
  await page.reload();
  const mode = page.getByRole('group', { name: 'การแสดงผลแผนที่' });
  await expect(page.locator('.lift image')).toHaveCount(1);
  await mode.getByRole('button', { name: 'รูป', exact: true }).click();
  await expect(page.locator('.lift image')).toHaveCount(1);
  await mode.getByRole('button', { name: 'สี', exact: true }).click();
  await expect(page.locator('.lift image')).toHaveCount(0);
  await expect(page.locator('.lift .top')).toHaveClass(/visited/);
  const box = (await page.locator('path.region.selected').boundingBox())!;
  const hit = await page.evaluate(
    ([x, y]) => (document.elementFromPoint(x, y) as SVGElement).dataset.id,
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(hit).toBe('TH-50');
});

test('the chosen place still shows keyboard focus', async ({ page }) => {
  await start(page);
  await open(page, '/THA?r=TH-50');
  await page.locator('path.region.selected').focus();
  await page.keyboard.press('ArrowRight');
  const dash = () =>
    page.locator('.selection').evaluate((e) => getComputedStyle(e).strokeDasharray);
  expect(await dash()).toBe('none');
  await page.keyboard.press('ArrowLeft');
  expect(await dash()).not.toBe('none');
});

test('small countries keep their 16px target in a wide window', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 963 });
  await page.goto('/#/map');
  const size = () =>
    page.evaluate(() => document.querySelector('circle.hit')!.getBoundingClientRect().width);
  await expect.poll(size).toBeGreaterThan(15.5);
  expect(await size()).toBeLessThan(16.5);
});

test('a rubber stamp presses the mark; quick repeats show only the mark', async ({ page }) => {
  await start(page);
  await page.goto('/#/map/THA?r=TH-50');
  // read in the page right after the press: the stamp is gone in about a second
  const seen = await page.getByRole('radio', { name: 'เคยไป' }).evaluate(async (e) => {
    (e as HTMLElement).click();
    while (!document.querySelector('.stamp')) await new Promise(requestAnimationFrame);
    const mark = document.querySelector('.stamp')!.getAnimations()[0];
    return {
      tool: document.querySelectorAll('.tool.visited').length,
      delay: Number(mark.effect!.getComputedTiming().delay),
    };
  });
  expect(seen.tool).toBe(1);
  expect(seen.delay).toBeGreaterThanOrEqual(150); // 36% of the 420 ms press: the tool is down
  await page.getByRole('radio', { name: 'เคยอยู่' }).click();
  await expect(page.locator('.stamp.lived')).toHaveCount(1);
  await expect(page.locator('.tool')).toHaveCount(0);
  await expect(page.locator('.stamp')).toHaveCount(0); // gone by itself
});

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('the place is lifted at once and no tool drops', async ({ page }) => {
    await start(page);
    await page.goto('/#/map/THA?r=TH-50');
    await expect(page.locator('.lift')).toHaveCount(1);
    expect(await page.locator('.lift').evaluate((e) => e.getAnimations().length)).toBe(0);
    expect((await lifted(page)).x).toBeGreaterThan(4.5);
    await page.getByRole('radio', { name: 'เคยไป' }).click();
    await expect(page.locator('.stamp')).toHaveCount(1);
    await expect(page.locator('.tool, .confetti')).toHaveCount(0);
  });
});
