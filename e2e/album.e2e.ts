import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { seedTrips, tripId, type SeedTrip } from './seed';

type Page = import('@playwright/test').Page;

const WIDE = { w: 2048, h: 1536 };
const TALL = { w: 1536, h: 2048 };
const mixed = (n: number) => Array.from({ length: n }, (_, i) => (i % 3 ? WIDE : TALL));
const album = (n = 1) => `/#/trip/${tripId(n)}/album`;
const next = (page: Page) => page.getByRole('button', { name: 'หน้าถัดไป' });
const view = (page: Page) => page.locator('.spread:not([inert])');

async function seed(page: Page, trips: SeedTrip[], at = '/#/map') {
  await page.goto('/#/map');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await seedTrips(page, trips);
  await page.goto(at);
  await page.reload();
}

/** Every photo on the pages in view is painted. */
const loaded = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLImageElement>('.spread:not([inert]) img')].every(
      (i) => i.naturalWidth > 0,
    ),
  );

/** Everything on the pages in view stays inside its page, and the window never scrolls sideways. */
async function expectFits(page: Page, what: string) {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push('window scrolls sideways');
    for (const p of document.querySelectorAll('.spread:not([inert]) .page')) {
      const a = p.getBoundingClientRect();
      for (const e of p.querySelectorAll('p, h2, li, button, .print, svg')) {
        const b = e.getBoundingClientRect();
        if (
          b.left < a.left - 1 ||
          b.right > a.right + 1 ||
          b.top < a.top - 1 ||
          b.bottom > a.bottom + 1
        )
          out.push(`${e.tagName}.${e.getAttribute('class')} ${Math.round(b.bottom - a.bottom)}`);
      }
    }
    return out;
  });
  expect(bad, what).toEqual([]);
}
async function everyPage(page: Page, visit: (n: number) => Promise<void>) {
  await expect(view(page).locator('.title')).toBeVisible();
  for (let n = 0; ; n++) {
    await visit(n);
    if (await next(page).isDisabled()) return n + 1;
    await next(page).click();
  }
}

const LONG: SeedTrip = {
  startDate: '2024-02-10',
  endDate: '2024-03-15',
  regionIds: Array.from({ length: 77 }, (_, i) => `TH-${i + 10}`).filter(
    (x) => /TH-(1[0-9]|2[0-7]|3[0-9]|4[0-9]|5[0-8])$/.test(x) && !/TH-(28|29)$/.test(x),
  ),
  title: 'ทริปยาวมากกก '.repeat(16).slice(0, 200),
  note: 'วันนี้ไปเดินเล่นที่ตลาดแล้วกินข้าวซอย\n'.repeat(520).slice(0, 20_000),
  companions: Array.from({ length: 50 }, (_, i) => `เพื่อนคนที่${i}${'ก'.repeat(68)}`),
  photos: mixed(10).map((p) => ({ ...p, caption: 'คำบรรยายที่ยาวมาก '.repeat(120).slice(0, 2000) })),
};

test('an album opens from the timeline, the map panel and the trip; one Back returns', async ({
  page,
}) => {
  await seed(page, [
    { startDate: '2024-02-10', regionIds: ['TH-50'], title: 'เหนือ', photos: mixed(5) },
  ]);
  for (const from of ['#/stats?tab=timeline', '#/map/THA?r=TH-50', `#/trip/${tripId(1)}`]) {
    await page.goto(`/${from}`);
    await page.getByRole('link', { name: /^เปิดอัลบั้ม/ }).click();
    await expect(view(page).locator('.title')).toHaveText('เหนือ');
    await next(page).click();
    await next(page).click();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${from.replace(/[?]/g, '[?]')}$`));
  }
});

test('a trip deleted in another tab closes its album', async ({ page }) => {
  await seed(page, [{ startDate: '2024', regionIds: ['TH-50'], photos: mixed(1) }], album());
  await expect(view(page).locator('.title')).toBeVisible();
  const other = await page.context().newPage();
  await other.goto(`/#/trip/${tripId(1)}`);
  await other.getByRole('button', { name: 'ลบทริป' }).click();
  await other.getByRole('button', { name: 'ลบ', exact: true }).click();
  await expect(page.getByText('ไม่พบทริปนี้')).toBeVisible();
  await page.reload();
  await expect(page.getByText('ไม่พบทริปนี้')).toBeVisible();
});

test('bad ids and unknown trips', async ({ page }) => {
  await page.goto('/#/trip/%3Cb%3E/album');
  await expect(page.locator('svg[role=group]')).toBeVisible();
  await page.goto('/#/trip/abc/album');
  await expect(page.getByText('ไม่พบทริปนี้')).toBeVisible();
  await expect(page.locator('.book')).toHaveCount(0);
});

test('a trip without photos or a note says so and leads to adding them', async ({ page }) => {
  await seed(page, [{ startDate: '2024', regionIds: ['THA'] }], album());
  await expect(view(page).locator('.title')).toHaveText('ไทย · 2024');
  await page.getByRole('link', { name: 'เพิ่มรูป' }).click();
  await expect(page.getByRole('heading', { name: 'แก้ไขทริป' })).toBeVisible();
});

for (const [width, height, locale] of [
  [360, 740, 'th'],
  [390, 844, 'en'],
  [1280, 800, 'en'],
  [1920, 963, 'th'],
] as const)
  test(`the longest texts stay on their pages at ${width}px (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await seed(page, [LONG], album());
    if (locale === 'en') {
      await page.evaluate(() => localStorage.setItem('atlasscrap.locale', 'en'));
      await page.reload();
    }
    await expect(view(page).locator('.title')).toBeVisible();
    const turn = page.getByRole('button', { name: /หน้าถัดไป|Next page/ });
    for (let i = 0; ; i++) {
      await expect.poll(() => loaded(page)).toBe(true);
      await expectFits(page, `view ${i}`);
      if (await turn.isDisabled()) break;
      await turn.click();
    }
    await expect(view(page).locator('.shapes path.land[d^="M"]')).toHaveCount(12);
    await expect(view(page).locator('.rest')).toContainText(String(LONG.regionIds.length - 12));
  });

test('fills a wide window; full-size photos are few; works by keyboard alone', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 963 });
  await seed(page, [LONG], album());
  await expect(view(page).locator('.title')).toBeVisible();
  const size = await page.evaluate(() => {
    const bar = document.querySelector('header')!.getBoundingClientRect().bottom;
    const turn = document.querySelector('.turn')!.getBoundingClientRect().bottom;
    const book = document.querySelector('.spread')!.getBoundingClientRect().height;
    return { share: book / (innerHeight - bar), turn, h: innerHeight };
  });
  expect(size.share).toBeGreaterThan(0.8);
  expect(size.turn).toBeLessThanOrEqual(size.h);

  // the note opens whole, and closes, by keyboard
  const all = page.getByRole('button', { name: 'อ่านทั้งหมด' });
  await page.getByRole('link', { name: 'แก้ไขทริป' }).focus();
  for (let i = 0; i < 15 && !(await all.evaluate((e) => e === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const whole = page.getByRole('dialog', { name: 'บันทึก' });
  await expect(whole).toBeVisible();
  await page.keyboard.press('ArrowRight'); // the album behind stays where it is
  await page.keyboard.press('Escape');
  await expect(whole).toBeHidden();
  await expect(page.getByText(/^หน้า 1–2 จาก/)).toBeVisible();

  // arrows turn; focus on a page put away moves to the new one
  await all.focus();
  await page.keyboard.press('ArrowRight');
  await expect(view(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const viewer = page.getByRole('dialog', { name: 'ดูรูป' });
  await expect(viewer.locator('img')).toBeVisible();
  const cap = await viewer.locator('.meta').evaluate((e) => e.getBoundingClientRect().height);
  expect(cap).toBeLessThan(963 * 0.31);
  await page.keyboard.press('Escape');
  await page.keyboard.press('End'); // while the photo is still on its way back
  await expect(next(page)).toBeDisabled();
  await expect(view(page)).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page.getByText(/^หน้า 1–2 จาก/)).toBeVisible();
});

test.describe('sharp screen', () => {
  test.use({ deviceScaleFactor: 2 });
  test('at most two full-size photos at a time', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 963 }); // room for 7 large prints in one view
    await seed(page, [{ startDate: '2024', regionIds: ['TH-50'], photos: mixed(10) }], album());
    const full = () =>
      page.evaluate(
        () => [...document.querySelectorAll('img')].filter((i) => i.naturalWidth > 600).length,
      );
    await everyPage(page, async (n) => {
      if (n < 3) await expect.poll(full).toBe(2);
      await page.waitForTimeout(300); // a third one would have arrived by now
      expect(await full()).toBeLessThanOrEqual(2);
    });
  });
});

test('500 places show 12 shapes and a count', async ({ page }) => {
  const ids = await (async () => {
    await page.goto('/#/map');
    return page.evaluate(async () => {
      const out: string[] = [];
      for (const f of performance.getEntriesByType('resource').map((r) => r.name))
        if (/\/geo\//.test(f))
          for (const g of (await (await fetch(f)).json()).objects.regions.geometries)
            out.push(g.properties.id);
      return [...new Set(out)];
    });
  })();
  const regionIds = Array.from({ length: 500 }, (_, i) => ids[i] ?? `XX-${i}`);
  await seed(page, [{ startDate: '2024', regionIds }], album());
  await expect(view(page).locator('.title')).toBeVisible();
  await page.keyboard.press('End');
  await expect(view(page).locator('.shapes li')).toHaveCount(12);
  await expect(view(page).locator('.rest')).toContainText('488');
  await expectFits(page, 'places');
});

test('an edit made just before opening the album is in it', async ({ page }) => {
  await seed(page, [{ startDate: '2024', regionIds: ['TH-50'] }], `/#/trip/${tripId(1)}`);
  await page.getByLabel('บันทึก').fill('ข้าวซอยอร่อยมาก');
  await page.getByRole('link', { name: 'เปิดอัลบั้ม' }).click();
  await expect(page.locator('.note')).toHaveText('ข้าวซอยอร่อยมาก');
  await page.goBack();
  // an invalid edit would be lost by leaving: the button waits, and says why
  await page.getByRole('button', { name: 'เอาเชียงใหม่ออก' }).click();
  const open = page.getByRole('button', { name: 'เปิดอัลบั้ม' });
  await expect(open).toBeDisabled();
  await expect(open).toHaveAccessibleDescription(/เลือกอย่างน้อย 1 พื้นที่/);
});

test('photo URLs stay steady over 10 trips through 30 photos', async ({ page }) => {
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
  await seed(page, [{ startDate: '2024', regionIds: ['TH-50'], photos: mixed(30) }], album());
  const urls = () => page.evaluate(() => (window as unknown as { __urls: () => number }).__urls());
  const views = await everyPage(page, async () => {});
  expect(views).toBe(7);
  await page.keyboard.press('Home');
  // cover and photo 1 (the same file), then photos 2 to 6 on the pages waiting behind
  await expect.poll(urls).toBe(6);
  for (let i = 0; i < 10; i++) {
    for (let n = 1; n < views; n++) await page.keyboard.press('ArrowRight');
    await expect(next(page)).toBeDisabled();
    for (let n = 1; n < views; n++) await page.keyboard.press('ArrowLeft');
    await expect(next(page)).toBeEnabled();
  }
  await expect.poll(urls).toBe(6);
  await page.goto('/#/settings');
  await expect.poll(urls).toBe(0);
});

for (const size of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
])
  test(`no serious accessibility violations at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size);
    await seed(page, [LONG], album());
    await everyPage(page, async (n) => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations, `view ${n}`).toEqual([]);
    });
    await page.keyboard.press('Home');
    if (size.width < 800) await next(page).click(); // the note is the second page
    await page.getByRole('button', { name: 'อ่านทั้งหมด' }).click();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
