import { expect, test } from './fixtures';
import { seedTrips, tripId } from './seed';

type Page = import('@playwright/test').Page;

const TALL = { w: 1536, h: 2048 };
const WIDE = { w: 2048, h: 1536 };
const viewer = (page: Page) => page.getByRole('dialog', { name: 'ดูรูป' });
const open = (page: Page, n: number) =>
  page.getByRole('button', { name: `ดูรูปที่ ${n}`, exact: true });

async function start(page: Page, photos = [TALL, WIDE, TALL], where = '') {
  // photo flights can be held, to look at one frame of them
  await page.addInitScript(() => {
    const w = window as unknown as { __hold: boolean; __flights: Animation[] };
    w.__flights = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const a = animate.apply(this, args);
      if (w.__hold) a.pause();
      w.__flights.push(a);
      return a;
    };
  });
  await page.goto('/#/map');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await seedTrips(page, [{ startDate: '2024', regionIds: ['TH-50'], photos }]);
  await page.goto(`/#/trip/${tripId(1)}${where}`);
  await page.reload();
}
const hold = (page: Page, on = true) =>
  page.evaluate((v) => void ((window as unknown as { __hold: boolean }).__hold = v), on);

/** Distance between the flying photo, at a given time of its flight, and a small picture (px). */
const offBy = (page: Page, thumb: string, at: number) =>
  page.evaluate(
    ([thumb, at]) => {
      const a = (window as unknown as { __flights: Animation[] }).__flights.at(-1)!;
      a.pause();
      a.currentTime = at as number;
      const img = document.querySelector<HTMLImageElement>('.lightbox img')!;
      const css = getComputedStyle(img);
      const m = new DOMMatrix(css.transform);
      const scale = Math.hypot(m.a, m.b);
      const inset = css.clipPath.match(/[\d.-]+(?=px)/g)!.map(Number);
      const [top, side] = [inset[0], inset[1] ?? inset[0]];
      const box = img.getBoundingClientRect();
      const small = document.querySelector(thumb as string)!;
      const t = small.getBoundingClientRect();
      const size = getComputedStyle(small);
      let tilt = 0; // of the page's own print, in radians
      for (let e: Element | null = small; e; e = e.parentElement)
        tilt += ((parseFloat(getComputedStyle(e).rotate) || 0) * Math.PI) / 180;
      return Math.max(
        Math.abs(Math.atan2(m.b, m.a) - tilt) * Math.hypot(t.width, t.height), // at a corner
        Math.abs(box.x + box.width / 2 - t.x - t.width / 2),
        Math.abs(box.y + box.height / 2 - t.y - t.height / 2),
        Math.abs((img.offsetWidth - 2 * side) * scale - parseFloat(size.width)),
        Math.abs((img.offsetHeight - 2 * top) * scale - parseFloat(size.height)),
      );
    },
    [thumb, at] as const,
  );

for (const [where, thumb] of [
  ['', (n: number) => `.grid > li:nth-child(${n}) .thumb img`],
  ['/album', (n: number) => `.spread:not([inert]) .photos li:nth-child(${n}) img`],
] as const)
  test(`a photo flies from its small picture and back${where && ' (album)'}`, async ({ page }) => {
    await start(page, [TALL, WIDE, TALL], where);
    let first = 1;
    if (where) {
      await expect(page.locator('.spread:not([inert]) .title')).toBeVisible();
      await page.keyboard.press('End'); // photos 2 and 3 are together on the second page of photos
      first = 2;
    }
    for (const n of [1, 2]) {
      const button = open(page, first + n - 1);
      await button.scrollIntoViewIfNeeded();
      await expect(button.locator('img')).not.toHaveJSProperty('naturalWidth', 0);
      await hold(page);
      await button.click();
      expect(await offBy(page, thumb(n), 0), `opening ${n}`).toBeLessThan(1);
      // on to the other photo: closing goes back to the one on screen
      const other = 3 - n;
      await page.keyboard.press(other > n ? 'ArrowRight' : 'ArrowLeft');
      // a print leans back over 150 ms once it is no longer hovered or focused
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a instanceof CSSTransition)
            .map((a) => a.finished.catch(() => {})),
        ),
      );
      await page.keyboard.press('Escape');
      expect(await offBy(page, thumb(other), 259.99), `closing ${n}`).toBeLessThan(1);
      await hold(page, false);
      await page.evaluate(() =>
        (window as unknown as { __flights: Animation[] }).__flights.at(-1)!.play(),
      );
      await expect(viewer(page)).toBeHidden();
      await expect(button).toBeFocused();
    }
  });

test('closing on the way up, twice, out of sight or after a delete never gets stuck', async ({
  page,
}) => {
  await start(page, [TALL, ...Array(11).fill(WIDE)]);
  const button = open(page, 1);
  await expect(button.locator('img')).not.toHaveJSProperty('naturalWidth', 0);

  await button.click();
  await page.keyboard.press('Escape'); // still on its way up
  await expect(viewer(page)).toBeHidden();
  await expect(button).toBeFocused();

  await hold(page); // a flight that never ends
  await button.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(viewer(page)).toBeHidden();
  await button.click();
  const x = viewer(page).getByRole('button', { name: 'ปิด' });
  await x.click({ force: true });
  await x.click({ force: true });
  await expect(viewer(page)).toBeHidden();
  await hold(page, false);

  // the last photo is below the window: it fades
  await button.click();
  await page.keyboard.press('ArrowLeft');
  await expect(viewer(page)).toContainText('12 / 12');
  await page.keyboard.press('Escape');
  expect(
    await page.evaluate(() => {
      const a = (window as unknown as { __flights: Animation[] }).__flights.at(-1)!;
      return (a.effect as KeyframeEffect).getKeyframes().at(-1)!.opacity;
    }),
  ).toBe('0');
  await expect(viewer(page)).toBeHidden();

  // deleted in another tab while open
  await button.click();
  const other = await page.context().newPage();
  await other.goto(`/#/trip/${tripId(1)}`);
  await other.getByRole('button', { name: 'ลบรูปที่ 1', exact: true }).click();
  await other.getByRole('dialog').getByRole('button', { name: 'ลบ', exact: true }).click();
  await expect(viewer(page)).toContainText('1 / 11');
  await page.keyboard.press('Escape');
  await expect(viewer(page)).toBeHidden();
  // and it opens again as usual
  await open(page, 2).click();
  await expect(viewer(page)).toContainText('2 / 11');
});

test('a small picture that is not there yet does not stop the viewer', async ({ page }) => {
  await start(page);
  await expect(open(page, 1).locator('img')).not.toHaveJSProperty('naturalWidth', 0);
  await page
    .locator('.grid .thumb img')
    .first()
    .evaluate((i: HTMLImageElement) => i.removeAttribute('src'));
  await open(page, 1).click();
  await expect(viewer(page).locator('img')).toHaveJSProperty('naturalWidth', 768);
  await page.keyboard.press('Escape');
  await expect(viewer(page)).toBeHidden();
});

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('the viewer opens and closes at once', async ({ page }) => {
    await start(page);
    await expect(open(page, 1).locator('img')).not.toHaveJSProperty('naturalWidth', 0);
    await open(page, 1).click();
    const slow = await page.evaluate(
      () =>
        document.getAnimations().filter((a) => Number(a.effect!.getTiming().duration) > 1).length,
    );
    expect(slow).toBe(0);
    await expect(viewer(page)).toBeVisible();
    await page.keyboard.press('Escape');
    expect(await viewer(page).isVisible()).toBe(false);
    expect(
      await page.evaluate(() => (window as unknown as { __flights: [] }).__flights.length),
    ).toBe(0);
  });
});
