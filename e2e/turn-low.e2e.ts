import { expect, test } from './fixtures';
import { seedTrips, tripId } from './seed';

// scrollbars that take room, as on Windows and Linux (headless Chromium hides them)
test.use({
  launchOptions: {
    ignoreDefaultArgs: ['--hide-scrollbars'],
    executablePath: process.env.CHROMIUM_PATH,
  },
});

test('pages turn in a low window whose scrollbar takes room', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto('/#/map');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await seedTrips(page, [{ startDate: '2024', regionIds: ['TH-50'], photos: [{ w: 4, h: 3 }] }]);
  await page.goto(`/#/trip/${tripId(1)}/album`);
  await page.reload();
  await expect(page.locator('.spread:not([inert]) .title')).toBeVisible();
  const bar = await page
    .locator('main')
    .evaluate((m: HTMLElement) => m.offsetWidth - m.clientWidth);
  expect(bar).toBeGreaterThan(5);
  const b = (await page.locator('.book').boundingBox())!;
  const x = b.x + b.width - 30;
  await page.mouse.move(x, 200);
  await page.mouse.down();
  await page.mouse.move(x - b.width * 0.3, 200, { steps: 5 });
  await page.waitForTimeout(200);
  await expect(page.locator('.leaf')).toHaveCount(1);
  await page.mouse.move(x - b.width * 0.7, 200, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.leaf')).toHaveCount(0);
  await expect(page.locator('.turn p')).toHaveText('หน้า 3 จาก 3');
});
