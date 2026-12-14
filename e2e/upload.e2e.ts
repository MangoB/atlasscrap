import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

type Page = import('@playwright/test').Page;
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const FIX = 'tests/fixtures/';

async function newTrip(page: Page) {
  await page.goto('/#/trip/new?regions=JPN');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2019');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await expect(page).toHaveURL(/#\/trip\/[0-9a-f-]{36}$/);
}
const upload = (page: Page, files: string[]) =>
  page.locator('input[type=file]').setInputFiles(files.map((f) => FIX + f));
const cards = (page: Page) => page.locator('.grid > li');

/** Rows in the app's IndexedDB: live photos and stored blobs. */
const counts = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ photos: number; blobs: number }>((resolve, reject) => {
        const req = indexedDB.open('atlasscrap');
        req.onerror = reject;
        req.onsuccess = () => {
          const tx = req.result.transaction(['photos', 'photoBlobs']);
          const all = tx.objectStore('photos').getAll();
          const blobs = tx.objectStore('photoBlobs').count();
          tx.oncomplete = () => {
            resolve({
              photos: all.result.filter((r: { deleted?: true }) => !r.deleted).length,
              blobs: blobs.result,
            });
            req.result.close();
          };
        };
      }),
  );

test('upload, failures, duplicates, caption, cover, order, delete, lightbox (AC-P1–P5)', async ({
  page,
}) => {
  await newTrip(page);
  await upload(page, ['gps-rotated.jpg', 'not-an-image.jpg', 'gps.heic', 'plain.png']);
  await expect(page.getByRole('status').filter({ hasText: 'กำลังประมวลผล' })).toBeVisible();
  await expect(cards(page)).toHaveCount(3, { timeout: 60_000 });
  const failed = page.locator('.uploads li.failed');
  await expect(failed).toContainText('not-an-image.jpg');
  await expect(failed).toContainText('อ่านรูปนี้ไม่ได้');
  await expect(failed.getByRole('button', { name: 'ลองอีกครั้ง' })).toBeVisible();
  await failed.getByRole('button', { name: 'เอาออก' }).click();
  await expect(page.locator('.uploads')).toHaveCount(0);

  // the same file again is held back (AC-P3)
  await upload(page, ['gps-rotated.jpg']);
  const dup = page.locator('.uploads li.duplicate');
  await expect(dup).toContainText('มีรูปนี้ในทริปแล้ว', { timeout: 30_000 });
  await dup.getByRole('button', { name: 'เพิ่มอยู่ดี' }).click();
  await expect(cards(page)).toHaveCount(4);
  expect(await counts(page)).toEqual({ photos: 4, blobs: 8 });

  // first photo is the cover until another is chosen
  await expect(cards(page).nth(0).locator('.badge')).toHaveText('ปก');
  await page.getByRole('button', { name: 'ตั้งรูปที่ 2 เป็นปก' }).click();
  await expect(cards(page).nth(1).locator('.badge')).toHaveText('ปก');
  await expect(page.getByRole('button', { name: 'ตั้งรูปที่ 2 เป็นปก' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await expect(page.getByRole('status').filter({ hasText: 'เสร็จแล้ว: บันทึก' })).toBeVisible();

  await page.getByLabel('คำบรรยายรูปที่ 1').fill('ทะเลยามเช้า');
  await page.getByRole('button', { name: 'เลื่อนรูปที่ 1 ไปทีหลัง' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('คำบรรยายรูปที่ 2')).toHaveValue('ทะเลยามเช้า');
  // keyboard focus follows the moved photo
  await expect(page.getByRole('button', { name: 'เลื่อนรูปที่ 2 ไปทีหลัง' })).toBeFocused();

  // delete the cover: the first photo becomes the cover, blobs go too
  await page.getByRole('button', { name: 'ลบรูปที่ 1' }).click(); // photo that was #2 (the cover)
  await page.getByRole('dialog').getByRole('button', { name: 'ลบ', exact: true }).click();
  await expect(cards(page)).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'ดูรูปที่ 1' })).toBeFocused();
  await expect(cards(page).nth(0).locator('.badge')).toHaveText('ปก');
  expect(await counts(page)).toEqual({ photos: 3, blobs: 6 });

  await page.reload();
  await expect(page.getByLabel('คำบรรยายรูปที่ 1')).toHaveValue('ทะเลยามเช้า');
  await expect(cards(page).locator('img')).toHaveCount(3);
  for (const img of await cards(page).locator('img').all())
    await expect(img).toHaveJSProperty('complete', true);
  expect(await cards(page).locator('img').first().getAttribute('src')).toMatch(/^blob:/);

  // lightbox: arrows wrap, Esc closes and focus returns
  await page.getByRole('button', { name: 'ดูรูปที่ 1' }).click();
  const box = page.getByRole('dialog', { name: 'ดูรูป' });
  await expect(box).toBeVisible();
  await expect(box).toContainText('1 / 3');
  await expect(box).toContainText('ทะเลยามเช้า');
  await expect(box).toContainText('ถ่ายเมื่อ 10 มีนาคม ค.ศ. 2024'); // EXIF date, CE
  // the photo fits inside the dialog, above the control bar
  const img = (await box.locator('img').boundingBox())!;
  const bar = (await box.locator('.bar').boundingBox())!;
  const dlg = (await box.boundingBox())!;
  expect(img.y).toBeGreaterThanOrEqual(dlg.y);
  expect(img.y + img.height).toBeLessThanOrEqual(bar.y);
  await page.keyboard.press('ArrowLeft');
  await expect(box).toContainText('3 / 3');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(box).toContainText('2 / 3');
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(page.getByRole('button', { name: 'ดูรูปที่ 1' })).toBeFocused();

  const { violations } = await new AxeBuilder({ page: page as unknown as AxePage })
    .include('.photos')
    .analyze();
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
});

test('uploads keep going after leaving the trip page (AC-P1)', async ({ page }) => {
  await newTrip(page);
  const url = page.url();
  await upload(page, ['gps-rotated.jpg', 'plain.png']);
  await page.getByRole('link', { name: 'กลับไปที่แผนที่' }).click();
  await expect(page.locator('path.region').first()).toBeVisible();
  await expect.poll(async () => (await counts(page)).photos, { timeout: 30_000 }).toBe(2);
  await page.goto(url);
  await expect(cards(page)).toHaveCount(2);
});

test('storage full pauses the queue and keeps saved photos (AC-P6)', async ({ page }) => {
  // Make IndexedDB refuse blob writes while the flag is on, like a full disk.
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if ((window as unknown as { __full?: boolean }).__full && this.name === 'photoBlobs')
        throw new DOMException('full', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  await newTrip(page);
  await upload(page, ['plain.png']);
  await expect(cards(page)).toHaveCount(1, { timeout: 30_000 });

  await page.evaluate(() => ((window as unknown as { __full: boolean }).__full = true));
  await upload(page, ['gps-rotated.jpg', 'gps.heic']);
  const alert = page.getByRole('alert').filter({ hasText: 'พื้นที่เก็บในเบราว์เซอร์เต็ม' });
  await expect(alert).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.uploads li.failed').first()).toContainText('พื้นที่เก็บเต็ม');
  await expect(page.locator('.uploads li.failed')).toHaveCount(2); // both in-flight photos wait
  expect(await counts(page)).toEqual({ photos: 1, blobs: 2 }); // nothing half-written

  await page.evaluate(() => ((window as unknown as { __full: boolean }).__full = false));
  await alert.getByRole('button', { name: 'ทำต่อ' }).click();
  await expect(cards(page)).toHaveCount(3, { timeout: 60_000 });
  await expect(page.locator('.uploads')).toHaveCount(0);
});

test('10 photos of 12 MP in under 30 s without long main-thread tasks (AC-Q1)', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await newTrip(page);
  await page.evaluate(async () => {
    const w = window as unknown as { __long: number[] };
    w.__long = [];
    new PerformanceObserver((l) =>
      l.getEntries().forEach((e) => w.__long.push(e.duration)),
    ).observe({ type: 'longtask', buffered: false });
    // distinct synthetic 4000x3000 JPEGs (gradient + noise band, so each hash differs)
    const files: File[] = [];
    for (let i = 0; i < 10; i++) {
      const c = new OffscreenCanvas(4000, 3000);
      const g = c.getContext('2d')!;
      const grad = g.createLinearGradient(0, 0, 4000, 3000);
      grad.addColorStop(0, `hsl(${i * 36} 70% 50%)`);
      grad.addColorStop(1, '#123');
      g.fillStyle = grad;
      g.fillRect(0, 0, 4000, 3000);
      for (let k = 0; k < 2000; k++) {
        g.fillStyle = `hsl(${(k * 7 + i) % 360} 60% 60%)`;
        g.fillRect((k * 97) % 4000, (k * 53 + i * 11) % 3000, 40, 40);
      }
      files.push(
        new File([await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })], `p${i}.jpg`),
      );
    }
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    w.__long = []; // generating the files above is test setup, not the app
    (window as unknown as { __t0: number }).__t0 = performance.now();
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(cards(page)).toHaveCount(10, { timeout: 60_000 });
  const { ms, long } = await page.evaluate(() => {
    const w = window as unknown as { __long: number[]; __t0: number };
    return { ms: performance.now() - w.__t0, long: Math.max(0, ...w.__long) };
  });
  console.log('10 x 12MP upload', Math.round(ms), 'ms, longest task', Math.round(long), 'ms');
  expect(ms).toBeLessThan(30_000);
  expect(long).toBeLessThan(200);
});

test('photos keep the order they were picked in, even when a later one finishes first', async ({
  page,
}) => {
  await newTrip(page);
  await upload(page, ['gps.heic', 'plain.png', 'gps-rotated.jpg']); // HEIC decodes slowest
  await expect(cards(page)).toHaveCount(3, { timeout: 60_000 });
  const sizes = await page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('atlasscrap');
        req.onerror = reject;
        req.onsuccess = () => {
          const all = req.result.transaction('photos').objectStore('photos').getAll();
          all.onsuccess = () => {
            type Row = { order: number; width: number; height: number; takenAt?: string };
            resolve(
              (all.result as Row[])
                .sort((a, b) => a.order - b.order)
                .map((r) => `${r.width}x${r.height}${r.takenAt ? ' dated' : ''}`),
            );
            req.result.close();
          };
        };
      }),
  );
  expect(sizes).toEqual(['2016x1512', '1200x900', '1536x2048 dated']); // heic, png, jpeg
});

test('a long unbroken caption keeps the lightbox controls on a phone screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await newTrip(page);
  await upload(page, ['plain.png']);
  await expect(cards(page)).toHaveCount(1, { timeout: 30_000 });
  await page
    .getByLabel('คำบรรยายรูปที่ 1')
    .fill('ร้านนี้ https://maps.app.goo.gl/AbCdEfGhIjKlMnOpQrStUv123456 อร่อยมาก');
  await page.getByRole('button', { name: 'ดูรูปที่ 1' }).click();
  const box = page.getByRole('dialog', { name: 'ดูรูป' });
  for (const btn of await box.getByRole('button').all()) {
    const b = (await btn.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(390);
  }
});
