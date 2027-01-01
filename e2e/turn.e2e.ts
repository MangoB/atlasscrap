import { expect, test } from './fixtures';
import { seedTrips, tripId } from './seed';

type Page = import('@playwright/test').Page;

const photos = Array.from({ length: 10 }, (_, i) =>
  i % 3 ? { w: 2048, h: 1536 } : { w: 1536, h: 2048 },
);
const PHONE = { width: 390, height: 844 };
const view = (page: Page) => page.locator('.spread:not([inert])');
const sheet = (page: Page) => page.locator('.host .leaf');
const at = (page: Page, text: string) => expect(page.locator('.turn p')).toHaveText(text);
const next = (page: Page) => page.getByRole('button', { name: 'หน้าถัดไป' });

async function start(page: Page, size?: { width: number; height: number }) {
  if (size) await page.setViewportSize(size);
  await page.goto('/#/map');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await seedTrips(page, [{ startDate: '2024', regionIds: ['TH-50'], photos }]);
  await page.goto(`/#/trip/${tripId(1)}/album`);
  await page.reload();
  await expect(view(page).locator('.title')).toBeVisible();
}
async function box(page: Page) {
  const b = (await page.locator('.book').boundingBox())!;
  return { ...b, y: b.y + b.height / 2 };
}

/** One finger: touch events through the browser, so touch-action and the tap-to-click rules apply. */
async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: y! }],
    });
  return {
    async drag(x0: number, x1: number, y: number, { y1 = y, wait = 0 } = {}) {
      await send('touchStart', x0, y);
      for (let i = 1; i <= 8; i++) {
        await send('touchMove', x0 + ((x1 - x0) * i) / 8, y + ((y1 - y) * i) / 8);
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(wait);
      await send('touchEnd');
    },
    async tap(x: number, y: number) {
      await send('touchStart', x, y);
      await send('touchMove', x + 3, y + 2); // a real finger is never still
      await send('touchEnd');
    },
  };
}

test('button, key, drag and flick lead to the same page, and leave no sheet behind', async ({
  page,
}) => {
  await start(page, { width: 1440, height: 900 });
  const b = await box(page);
  const right = b.x + b.width - 30;
  const ways = [
    () => next(page).click(),
    () => page.keyboard.press('ArrowRight'),
    async () => {
      await page.mouse.move(right, b.y);
      await page.mouse.down();
      await page.mouse.move(right - b.width * 0.3, b.y, { steps: 6 });
      await expect(sheet(page)).toHaveCount(1);
      await at(page, 'หน้า 1–2 จาก 6'); // not turned until it is let go
      await page.mouse.move(right - b.width * 0.6, b.y, { steps: 6 });
      await page.mouse.up();
    },
    async () => {
      await page.mouse.move(right, b.y);
      await page.mouse.down();
      await page.mouse.move(right - 160, b.y, { steps: 4 }); // short but quick
      await page.mouse.up();
    },
  ];
  for (const [i, way] of ways.entries()) {
    await way();
    await expect(sheet(page), `way ${i}`).toHaveCount(1);
    await at(page, 'หน้า 3–4 จาก 6');
    await expect(sheet(page), `way ${i}`).toHaveCount(0);
    await expect(view(page)).toHaveAttribute('data-i', '1');
    await page.keyboard.press('ArrowLeft');
    await at(page, 'หน้า 1–2 จาก 6');
    await expect(sheet(page)).toHaveCount(0);
  }
  // let go before half way: back where it was; the same at the first and last page
  await page.mouse.move(right, b.y);
  await page.mouse.down();
  await page.mouse.move(right - b.width * 0.35, b.y, { steps: 6 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await expect(sheet(page)).toHaveCount(0);
  await at(page, 'หน้า 1–2 จาก 6');
  await page.mouse.move(b.x + 30, b.y);
  await page.mouse.down();
  await page.mouse.move(right, b.y, { steps: 6 });
  await expect(sheet(page)).toHaveCount(0);
  await page.mouse.up();
  await at(page, 'หน้า 1–2 จาก 6');
});

test('turning fast, a key in the middle of a drag and a new window size never get stuck', async ({
  page,
}) => {
  await start(page, PHONE);
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'ArrowRight'])
    await page.keyboard.press(key);
  await at(page, 'หน้า 4 จาก 6');
  await expect(sheet(page)).toHaveCount(0);

  const b = await box(page);
  await page.mouse.move(b.x + b.width - 40, b.y);
  await page.mouse.down();
  await page.mouse.move(b.x + 100, b.y, { steps: 5 });
  await page.keyboard.press('ArrowLeft');
  await page.mouse.move(b.x + 40, b.y);
  await page.mouse.up();
  await at(page, 'หน้า 3 จาก 6');
  await expect(sheet(page)).toHaveCount(0);

  await page.mouse.move(b.x + b.width - 40, b.y);
  await page.mouse.down();
  await page.mouse.move(b.x + 100, b.y, { steps: 5 });
  await expect(sheet(page)).toHaveCount(1);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(sheet(page)).toHaveCount(0);
  await page.mouse.up();
  await at(page, 'หน้า 3–4 จาก 6');
});

for (const input of ['mouse', 'finger'] as const)
  test.describe(input, () => {
    test.use({ hasTouch: input === 'finger' });
    test('a drag that starts on a photo turns; a press on a photo opens it', async ({ page }) => {
      await start(page, PHONE);
      await next(page).click();
      await expect(sheet(page)).toHaveCount(0);
      const p = (await view(page).locator('.photo').boundingBox())!;
      const [x, y] = [p.x + p.width / 2, p.y + p.height / 2];
      const viewer = page.getByRole('dialog', { name: 'ดูรูป' });
      const touch = input === 'finger' ? await finger(page) : null;
      if (touch) await touch.tap(x, y);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 5, y + 3);
        await page.mouse.up();
      }
      await expect(viewer).toBeVisible();
      await expect(sheet(page)).toHaveCount(0);
      await at(page, 'หน้า 2 จาก 6');
      await page.keyboard.press('Escape');
      await expect(viewer).toBeHidden();

      if (touch) await touch.drag(x + 60, x - 120, y);
      else {
        await page.mouse.move(x + 60, y);
        await page.mouse.down();
        await page.mouse.move(x - 120, y, { steps: 6 });
        await page.mouse.up();
      }
      await at(page, 'หน้า 3 จาก 6');
      await expect(sheet(page)).toHaveCount(0);
      await expect(viewer).toBeHidden();
      // and the next press works as usual
      await view(page).locator('.photo').first().click();
      await expect(viewer).toBeVisible();
    });
  });

test.describe('finger', () => {
  test.use({ hasTouch: true });
  test('the sides of the screen and up and down are left to the phone', async ({ page }) => {
    await start(page, PHONE);
    await next(page).click();
    await expect(sheet(page)).toHaveCount(0);
    const { drag } = await finger(page);
    await drag(15, 300, 500); // the back gesture of a phone
    await drag(200, 180, 600, { y1: 300 });
    await at(page, 'หน้า 2 จาก 6');
    await expect(sheet(page)).toHaveCount(0);
  });
});

test('one page at a time, focus follows back to the first page', async ({ page }) => {
  await start(page, PHONE);
  await next(page).click();
  await view(page).locator('.photo').focus();
  await page.keyboard.press('ArrowLeft');
  await at(page, 'หน้า 1 จาก 6');
  await expect(view(page)).toBeFocused();
  await expect(sheet(page)).toHaveCount(0);
  await expect(view(page)).toBeFocused();
});

test('a drag never ends as a press, and never without a button held', async ({ page }) => {
  await start(page, PHONE);
  const viewer = page.getByRole('dialog', { name: 'ดูรูป' });
  await next(page).click();
  await expect(sheet(page)).toHaveCount(0);
  const p = (await view(page).locator('.photo').boundingBox())!;
  const [x, y] = [p.x + p.width / 2, p.y + p.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 4, y + 60, { steps: 4 }); // up and down, over the same photo
  await page.mouse.up();
  await page.waitForTimeout(100);
  await expect(viewer).toBeHidden();
  // pressed in the book, let go outside it before it counted as a drag
  const b = (await page.locator('.book').boundingBox())!;
  await page.mouse.move(b.x + 3, y);
  await page.mouse.down();
  await page.mouse.move(b.x - 3, y);
  await page.mouse.up();
  await page.mouse.move(x, y, { steps: 5 });
  await expect(sheet(page)).toHaveCount(0);
  // a key press right after a drag still opens the photo
  await view(page).locator('.photo').focus();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 60, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('Enter');
  await expect(viewer).toBeVisible();
});

test('the sheet is for the eyes only and never makes the window scroll', async ({ page }) => {
  for (const size of [PHONE, { width: 1440, height: 900 }]) {
    await page.setViewportSize(size);
    if (size === PHONE) await start(page);
    await page.keyboard.press('Home');
    await expect(sheet(page)).toHaveCount(0);
    const b = await box(page);
    await page.mouse.move(b.x + b.width - 30, b.y);
    await page.mouse.down();
    for (const share of [0.1, 0.4, 0.7, 0.9]) {
      await page.mouse.move(b.x + b.width - 30 - b.width * share, b.y);
      await expect(page.locator('.host[inert][aria-hidden=true] .face')).toHaveCount(12);
      const r = await page.evaluate(() => {
        const main = document.querySelector('main')!;
        const width = document.querySelector<HTMLElement>('.sheet')!.offsetWidth;
        return {
          scrolls:
            document.documentElement.scrollWidth > innerWidth ||
            main.scrollLeft !== 0 ||
            getComputedStyle(main).overflowX !== 'hidden',
          ids: document.querySelectorAll('.host [id]').length,
          left: width % 6,
        };
      });
      expect(r).toEqual({ scrolls: false, ids: 0, left: 0 });
    }
    await page.mouse.up();
    await expect(sheet(page)).toHaveCount(0);
  }
});

test('turning stays smooth', async ({ page }) => {
  await start(page, PHONE);
  await page.waitForTimeout(500);
  const p95 = await page.evaluate(async () => {
    const frames: number[] = [];
    let on = true;
    const f = (t: number) => {
      frames.push(t);
      if (on) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
    for (let i = 0; i < 4; i++) {
      document.querySelectorAll<HTMLButtonElement>('.turn button')[1].click();
      if (!document.querySelector('.leaf')) throw new Error('no sheet');
      await new Promise((r) => setTimeout(r, 700));
    }
    on = false;
    const d = frames.slice(1).map((t, i) => t - frames[i]);
    return d.toSorted((a, b) => a - b)[Math.floor(d.length * 0.95)];
  });
  console.log('page turn p95', p95);
  expect(p95).toBeLessThan(20);
});

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('pages change at once, by button and by drag', async ({ page }) => {
    await start(page, PHONE);
    await next(page).click();
    await expect(sheet(page)).toHaveCount(0);
    await at(page, 'หน้า 2 จาก 6');
    const b = await box(page);
    await page.mouse.move(b.x + b.width - 40, b.y);
    await page.mouse.down();
    await page.mouse.move(b.x + 100, b.y, { steps: 5 });
    await expect(sheet(page)).toHaveCount(0);
    await page.mouse.up();
    await at(page, 'หน้า 3 จาก 6');
  });
});
