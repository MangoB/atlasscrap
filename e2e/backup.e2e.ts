import AxeBuilder from '@axe-core/playwright';
import { BlobReader, BlobWriter, ZipReader, ZipWriter } from '@zip.js/zip.js';
import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures';

type Page = import('@playwright/test').Page;
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

// Playwright cannot drive the native save picker: use the download path (browsers without the picker).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    () => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker,
  );
});

async function tripWithPhoto(page: Page, year: string) {
  await page.goto('/#/trip/new?regions=JPN');
  await page.getByLabel('ปี (ค.ศ.)').first().fill(year);
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/plain.png');
  await expect(page.locator('.grid > li')).toHaveCount(1, { timeout: 30_000 });
}

async function exportZip(page: Page, dir: string) {
  await page.goto('/#/settings');
  await expect(page.getByText('ยังไม่เคยแบ็กอัป')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'ส่งออกแบ็กอัป (.zip)' }).click();
  const d = await download;
  expect(d.suggestedFilename()).toMatch(/^atlasscrap-backup-\d{4}-\d{2}-\d{2}\.zip$/);
  const path = `${dir}/${d.suggestedFilename()}`;
  await d.saveAs(path);
  await expect(page.getByText(/^แบ็กอัปล่าสุด/)).toBeVisible();
  return path;
}

test('export, then replace-import on a fresh browser (AC-B1, AC-B3)', async ({
  page,
  browser,
}, info) => {
  await tripWithPhoto(page, '2019');
  const zip = await exportZip(page, info.outputDir);

  const other = await browser.newContext({ baseURL: info.project.use.baseURL });
  const p2 = await other.newPage();
  await p2.addInitScript(
    () => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker,
  );
  await p2.goto('/#/settings');
  await p2.locator('input[type=file][accept*=zip]').setInputFiles(zip);
  await expect(p2.getByText(/ไฟล์นี้มีทริป 1 ทริป, รูป 1 รูป/)).toBeVisible();
  await expect(p2.getByLabel(/รวมกับข้อมูลในเครื่อง/)).toBeChecked(); // merge is the default
  await p2.getByLabel(/แทนที่ทั้งหมด/).check();
  await p2.getByRole('button', { name: 'นำเข้า', exact: true }).click();
  const dialog = p2.getByRole('dialog', { name: 'แทนที่ข้อมูลทั้งหมด?' });
  await expect(dialog.getByRole('button', { name: 'ยกเลิก' })).toBeFocused();
  const { violations } = await new AxeBuilder({ page: p2 as unknown as AxePage }).analyze();
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);
  await dialog.getByRole('button', { name: 'แทนที่' }).click();
  await expect(p2.getByText('นำเข้าเสร็จแล้ว อัปเดตทริป 1, รูป 1, สถานะพื้นที่ 1 รายการ')).toBeVisible();

  await p2.goto('/#/map?r=JPN');
  const trips = p2.getByRole('complementary').getByRole('region', { name: 'ทริปที่นี่' });
  await trips.getByRole('link', { name: /^(?!เปิดอัลบั้ม)/ }).click();
  await expect(p2.locator('.grid > li img')).toHaveJSProperty('complete', true);
  expect(
    await p2.locator('.grid > li img').evaluate((i: HTMLImageElement) => i.naturalWidth),
  ).toBeGreaterThan(0);
  await other.close();
});

test('merge keeps local trips; bad files are refused with a message (AC-B2)', async ({
  page,
}, info) => {
  await tripWithPhoto(page, '2019');
  const zip = await exportZip(page, info.outputDir);
  await tripWithPhoto(page, '2020'); // made after the backup

  await page.goto('/#/settings');
  const input = page.locator('input[type=file][accept*=zip]');
  await input.setInputFiles({
    name: 'x.zip',
    mimeType: 'application/zip',
    buffer: Buffer.from('hello'),
  });
  await expect(page.getByRole('alert')).toHaveText('ไฟล์นี้ไม่ใช่แบ็กอัปของ AtlasScrap');

  await input.setInputFiles(zip);
  await page.getByRole('button', { name: 'นำเข้า', exact: true }).click();
  await expect(page.getByText(/^นำเข้าเสร็จแล้ว/)).toBeVisible();
  await page.goto('/#/map?r=JPN');
  const trips = page.getByRole('complementary').getByRole('region', { name: 'ทริปที่นี่' });
  await expect(trips.getByRole('link', { name: /^(?!เปิดอัลบั้ม)/ })).toHaveCount(2);
});

test('export-first closes the replace dialog; a second tab cannot import at the same time', async ({
  page,
  context,
}, info) => {
  await tripWithPhoto(page, '2019');
  const zip = await exportZip(page, info.outputDir);
  const input = page.locator('input[type=file][accept*=zip]');
  await input.setInputFiles(zip);
  await expect(page.getByText(/ไฟล์นี้มีทริป/)).toBeFocused(); // the next step gets focus
  await page.getByLabel(/แทนที่ทั้งหมด/).check();
  await page.getByRole('button', { name: 'นำเข้า', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'แทนที่ข้อมูลทั้งหมด?' });
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'ส่งออกข้อมูลปัจจุบันเก็บไว้ก่อน' }).click();
  await expect(dialog).toBeHidden(); // replace cannot race the export
  await download;
  await expect(page.getByText(/^บันทึก atlasscrap-backup-/)).toBeVisible();

  // this tab still holds the staged import: another tab is told to wait
  const other = await context.newPage();
  await other.goto('/#/settings');
  await other.locator('input[type=file][accept*=zip]').setInputFiles(zip);
  await expect(other.getByRole('alert')).toHaveText(/กำลังนำเข้าอยู่ในแท็บอื่น/);
  await page.getByRole('button', { name: 'นำเข้า', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'แทนที่', exact: true }).click();
  await expect(page.getByText(/^นำเข้าเสร็จแล้ว/)).toBeVisible();
});

test('a photo from an edited backup loses its EXIF and GPS, and still stands upright', async ({
  page,
}, info) => {
  await tripWithPhoto(page, '2019');
  const own = new ZipReader(
    new BlobReader(new Blob([readFileSync(await exportZip(page, info.outputDir))])),
  );
  // a landscape JPEG with the EXIF of a phone photo (rotation 6 and a GPS position)
  const phone = readFileSync('tests/fixtures/gps-rotated.jpg');
  const at = phone.indexOf('Exif') - 4; // its segment: ff e1, length, data
  const exif = phone.subarray(at, at + 2 + phone.readUInt16BE(at + 2));
  const plain = await page.evaluate(async () => {
    const c = new OffscreenCanvas(400, 300);
    c.getContext('2d')!.fillRect(0, 0, 200, 150);
    const blob = await c.convertToBlob({ type: 'image/jpeg' });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  const jpeg = Buffer.concat([Buffer.from(plain.slice(0, 2)), exif, Buffer.from(plain.slice(2))]);
  const out = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  for (const e of await own.getEntries()) {
    if (e.directory) continue;
    const photo = e.filename.startsWith('photos/');
    let body = photo ? new Blob([jpeg]) : await e.getData(new BlobWriter());
    if (e.filename === 'data/photos.json')
      body = new Blob([(await body.text()).replace('image/webp', 'image/jpeg')]);
    await out.add(e.filename.replace(photo ? '.webp' : '\0', '.jpg'), new BlobReader(body));
  }
  const zip = Buffer.from(await (await out.close()).arrayBuffer());

  await page.locator('input[type=file][accept*=zip]').setInputFiles({
    name: 'edited.zip',
    mimeType: 'application/zip',
    buffer: zip,
  });
  await page.getByLabel(/แทนที่ทั้งหมด/).check();
  await page.getByRole('button', { name: 'นำเข้า', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'แทนที่', exact: true }).click();
  await expect(page.getByText(/^นำเข้าเสร็จแล้ว/)).toBeVisible();

  const stored = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open('atlasscrap');
      r.onsuccess = () => res(r.result);
    });
    const all = (store: string) =>
      new Promise<Record<string, unknown>[]>((res) => {
        const g = db.transaction(store).objectStore(store).getAll();
        g.onsuccess = () => res(g.result);
      });
    const [row] = await all('photos');
    const files = [];
    for (const { variant, blob } of (await all('photoBlobs')) as {
      variant: string;
      blob: Blob;
    }[]) {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'none' });
      const text = new TextDecoder('latin1').decode(await blob.arrayBuffer());
      files.push({
        variant,
        exif: /exif/i.test(text),
        w: bmp.width,
        h: bmp.height,
        type: blob.type,
      });
    }
    db.close();
    return { row, files };
  });
  const { row, files } = stored;
  expect(files.map((f) => f.exif)).toEqual([false, false]);
  const display = files.find((f) => f.variant === 'display')!;
  expect([display.w, display.h]).toEqual([300, 400]); // turned for good
  expect([row.width, row.height, row.mime]).toEqual([display.w, display.h, display.type]);
});
