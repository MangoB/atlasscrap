import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { seedTrips } from './seed';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.locator('path.region').first().waitFor();
  await seedTrips(page, [
    { startDate: '2024-03-02', regionIds: ['JPN'], companions: ['Mai', 'Ploy'] },
    { startDate: '2023', regionIds: ['TH-50'], companions: ['mai'] },
  ]);
  await page.goto('/#/stats');
  await page.reload(); // written behind the app's back
  await page.locator('[data-tile="world"]').waitFor();
});

test('a photo and colour for a companion, shown in stats, timeline and trip', async ({ page }) => {
  await page.getByRole('button', { name: 'ตั้งรูปและสีของ Mai' }).click();
  const dialog = page.getByRole('dialog', { name: 'รูปและสีของ Mai' });
  await expect(dialog).toBeVisible();
  await dialog.locator('input[type=file]').setInputFiles('tests/fixtures/gps-rotated.jpg');
  const stage = dialog.getByRole('application');
  await expect(stage).toBeFocused();
  await dialog.getByLabel('ซูม').fill('2');
  const left = () => stage.locator('img').evaluate((i) => parseFloat(i.style.left));
  const before = await left();
  const box = (await stage.boundingBox())!;
  await page.mouse.move(box.x + 80, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 110, box.y + 80, { steps: 3 });
  await page.mouse.up();
  expect(await left()).toBeGreaterThan(before + 10);
  await stage.press('Shift+ArrowLeft');
  await dialog.getByRole('radio', { name: 'เขียว' }).check();
  const axe = await new AxeBuilder({ page }).include('dialog').analyze();
  expect(axe.violations).toEqual([]);
  await dialog.getByRole('button', { name: 'บันทึก' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'ตั้งรูปและสีของ Mai' })).toBeFocused();

  // decoded, not only present: the page's CSP must allow it
  const shown = page.locator('.avatar img');
  const drawn = () => shown.evaluateAll((l) => l.map((i) => (i as HTMLImageElement).naturalWidth));
  await expect.poll(drawn).toEqual([128]);
  await page.goto('/#/stats?tab=timeline');
  await expect.poll(drawn).toEqual([128, 128]); // both spellings of the name
  await page.reload();
  await expect.poll(drawn).toEqual([128, 128]);

  await page.locator('a.trip').first().click();
  await expect(page.locator('.who')).toHaveCount(2);
  const chips = await new AxeBuilder({ page })
    .include('.who')
    .withRules(['label-content-name-mismatch'])
    .analyze();
  expect(chips.violations).toEqual([]);
  await expect.poll(drawn).toEqual([128]);
  await page.getByRole('button', { name: 'ตั้งรูปและสีของ Mai' }).click();
  await expect(dialog.getByRole('radio', { name: 'เขียว' })).toBeChecked();
  await dialog.getByRole('button', { name: 'เอารูปออก' }).click();
  await dialog.getByRole('button', { name: 'บันทึก' }).click();
  await expect(shown).toHaveCount(0);
  await expect(page.locator('.save-state')).not.toContainText('ไม่ได้');
});

test('cancel and a bad file change nothing', async ({ page }) => {
  await page.getByRole('button', { name: 'ตั้งรูปและสีของ Ploy' }).click();
  const dialog = page.getByRole('dialog', { name: 'รูปและสีของ Ploy' });
  await dialog.locator('input[type=file]').setInputFiles('tests/fixtures/not-an-image.jpg');
  await expect(dialog.getByRole('alert')).not.toBeEmpty();
  await dialog.getByRole('radio', { name: 'เทา' }).check();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('.avatar img')).toHaveCount(0);
});

test('data cleared in another tab stays cleared: the old tab asks for a reload', async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await other.goto('/privacy');
  await other.evaluate(
    () =>
      new Promise((res, rej) => {
        const r = indexedDB.deleteDatabase('atlasscrap');
        r.onsuccess = res;
        r.onerror = rej;
      }),
  );
  await expect(page.getByRole('button', { name: 'รีโหลด' })).toBeVisible();
  await page.getByRole('button', { name: 'ตั้งรูปและสีของ Mai' }).click();
  const dialog = page.getByRole('dialog', { name: 'รูปและสีของ Mai' });
  await dialog.getByRole('button', { name: 'บันทึก' }).click();
  await expect(dialog.getByRole('alert')).toContainText('บันทึกไม่ได้');
  expect(await other.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
});
