import { expect, test } from './fixtures';
import { seedTrips } from './seed';

const SIZES = [
  [320, 568],
  [390, 664],
  [768, 1024],
  [901, 700],
  [1001, 700],
  [1024, 768],
  [1280, 800],
  [1920, 963],
] as const;
const PAGES = [
  '#/map',
  '#/map/THA?r=TH-50',
  '#/trip/00000000-0000-4000-9000-000000000001',
  '#/stats',
  '#/stats?tab=book',
  '#/stats?tab=timeline',
  '#/settings',
];

for (const locale of ['th', 'en'])
  for (const [width, height] of SIZES)
    test(`every page fits a ${width}x${height} window (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.evaluate((l) => localStorage.setItem('atlasscrap.locale', l), locale);
      await page.reload();
      await seedTrips(page, [{ startDate: '2024-05', regionIds: ['TH-50'], title: 'ทริป' }]);
      for (const hash of PAGES) {
        await page.goto(`/${hash}`);
        await expect(page.locator('main').first()).toBeVisible();
        await expect(page.locator('header .chip')).toBeInViewport({ ratio: 1 });
        expect((await page.locator('header').first().boundingBox())!.height).toBeLessThan(70); // one row
        // the page itself never scrolls (its parts do): no sideways scroll, no gap under the app
        const over = () =>
          page.evaluate(() => {
            const e = document.documentElement;
            const main = document.querySelector('main')!;
            return [
              e.scrollWidth - innerWidth,
              e.scrollHeight - innerHeight,
              main.scrollWidth - main.clientWidth,
            ];
          });
        await expect.poll(over, { message: hash }).toEqual([0, 0, 0]);
      }
      await page.locator('header .chip').click();
      await expect(page.locator('#account-card')).toBeInViewport({ ratio: 1 });
    });

test('settings uses the width: one, two or three columns', async ({ page }) => {
  await page.goto('/#/settings');
  for (const [width, columns] of [
    [700, 1],
    [768, 2],
    [1024, 2],
    [1199, 2],
    [1280, 3],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    const lefts = await page
      .locator('.col')
      .evaluateAll((cols) => cols.map((c) => Math.round(c.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(columns);
    if (columns === 2) {
      // the two sides end at about the same height: no big empty area under one of them
      await expect
        .poll(async () => {
          const [left, right] = await page
            .locator('.half')
            .evaluateAll((halves) =>
              halves.map(
                (h) => h.lastElementChild!.lastElementChild!.getBoundingClientRect().bottom,
              ),
            );
          return Math.abs(left - right);
        })
        .toBeLessThan(250);
    }
  }
});
