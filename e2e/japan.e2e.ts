import { expect, test } from './fixtures';
import { seedTrips } from './seed';

test('Japan: drill in, select Okinawa from the inset, count and stats', async ({ page }) => {
  await page.goto('/#/map?r=JPN');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await page.getByRole('button', { name: /สำรวจจังหวัด/ }).click();
  await expect(page).toHaveURL(/#\/map\/JPN$/);
  await expect(page.locator('path.region')).toHaveCount(47);
  await expect(page.locator('svg.morphing')).toHaveCount(0);

  // the prefecture is a few thin islands: its large part in the inset is the click target
  await page.locator('.inset [data-id="JP-47"]').dispatchEvent('click');
  await expect(page.getByRole('heading', { name: 'โอกินาวา' })).toBeVisible();
  await page.getByRole('radio', { name: 'เคยไป' }).check();
  await expect(page.locator('.stamp')).toBeVisible(); // on the inset, still in sight
  await expect(page.locator('.inset .card')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.count')).toHaveText(/^1\/47 จังหวัด/);

  await page.goto('/#/stats');
  await expect(page.locator('[data-tile=JPN] .num')).toHaveText('1/47');
  await expect(page.locator('[data-tile=JPN] .label')).toHaveText('จังหวัดในญี่ปุ่น');
});

test('a Japanese city leads to its prefecture; the share image offers Japan', async ({ page }) => {
  await page.goto('/#/map');
  await page.getByRole('combobox').fill('โอตารุ');
  await page.getByRole('option').first().click();
  await expect(page).toHaveURL(/#\/map\/JPN\?r=JP-01$/);

  await seedTrips(page, [{ startDate: '2025-02', regionIds: ['JP-01', 'JP-13'] }]);
  await page.goto('/#/stats');
  await page.reload(); // raw IndexedDB writes do not notify the app
  await page.getByRole('button', { name: /แชร์/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ญี่ปุ่น' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'ญี่ปุ่น' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
