import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { seedMasks } from './masks';
import { seedTrips } from './seed';

type Page = import('@playwright/test').Page;
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

/** PNG chunk types in order, and the size from IHDR. */
function png(buf: Buffer) {
  expect(buf.subarray(1, 4).toString()).toBe('PNG');
  const chunks: string[] = [];
  for (let i = 8; i < buf.length;) {
    const len = buf.readUInt32BE(i);
    chunks.push(buf.subarray(i + 4, i + 8).toString('latin1'));
    i += 12 + len;
  }
  return { chunks, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

async function save(page: Page, name: RegExp) {
  const dialog = page.getByRole('dialog', { name: 'แชร์ภาพ' });
  const button = dialog.getByRole('button', { name: 'ดาวน์โหลด' });
  await expect(button).toBeEnabled({ timeout: 15_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  expect(download.suggestedFilename()).toMatch(name);
  const path = await download.path();
  if (process.env.SHARE_SHOTS)
    await download.saveAs(`${process.env.SHARE_SHOTS}/${download.suggestedFilename()}`);
  return readFileSync(path);
}

test('share image: templates, sizes, ASCII file names, no metadata, share sheet', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    // a device with a share sheet: records what would be shared
    Object.assign(navigator, {
      canShare: () => true,
      share: async (d: { files: File[] }) => {
        (window as unknown as { shared: string }).shared = `${d.files[0].name} ${d.files[0].type}`;
      },
    });
  });
  await page.goto('/#/stats');
  await seedTrips(page, [
    { startDate: '2024-03-02', regionIds: ['JPN', 'KOR', 'TH-50'], companions: ['มิ้นท์'] },
    { startDate: '2024-10-10', regionIds: ['TH-83', 'TH-10'], companions: ['มิ้นท์'] },
    { startDate: '2023-05-01', regionIds: ['FRA', 'ITA', 'TH-57'] },
  ]);
  await seedMasks(page, ['JPN', 'TH-50', 'FRA']);
  await page.evaluate(async () => {
    // the Japan photo belongs to the first 2024 trip: it becomes that trip's cover (a polaroid)
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open('atlasscrap');
      r.onsuccess = () => res(r.result);
    });
    const store = db.transaction('photos', 'readwrite').objectStore('photos');
    const id = '00000000-0000-4000-8000-000000000001';
    await new Promise((res) => {
      store.get(id).onsuccess = (e) => {
        const p = (e.target as IDBRequest).result;
        store.put({ ...p, tripId: '00000000-0000-4000-9000-000000000001' }).onsuccess = res;
      };
    });
    db.close();
  });
  await page.reload();
  await page.getByRole('button', { name: 'แชร์ภาพ' }).click();
  const dialog = page.getByRole('dialog', { name: 'แชร์ภาพ' });
  await expect(dialog).toBeVisible();

  // passport page, story, all years
  let p = png(await save(page, /^atlasscrap-story-all\.png$/));
  expect([p.w, p.h]).toEqual([1080, 1920]);
  expect(p.chunks.filter((c) => /tEXt|iTXt|zTXt|eXIf/.test(c))).toEqual([]);

  const axe = await new AxeBuilder({ page: page as unknown as AxePage })
    .include('dialog')
    .analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')).toEqual(
    [],
  );

  // sticker, square
  await dialog.getByRole('button', { name: 'สติกเกอร์' }).click();
  await dialog.getByRole('button', { name: 'สี่เหลี่ยม 1:1' }).click();
  p = png(await save(page, /^atlasscrap-square-all\.png$/));
  expect([p.w, p.h]).toEqual([1080, 1080]);

  // my year: one year (the newest), in English, Thailand map
  await dialog.getByRole('button', { name: 'ปีของฉัน' }).click();
  await dialog.getByRole('button', { name: 'ไทย', exact: true }).first().click();
  await dialog.getByRole('button', { name: 'EN' }).click();
  await expect(dialog.getByLabel('ปี')).toHaveValue('2024');
  await expect(dialog.getByText('ภาพนี้มีรูปหรือชื่อเพื่อนของคุณ')).toBeVisible(); // photos are on
  p = png(await save(page, /^atlasscrap-square-2024\.png$/));
  expect([p.w, p.h]).toEqual([1080, 1080]);

  // JPEG (offered with photos): no EXIF block
  await dialog.getByRole('button', { name: 'Story 9:16' }).click();
  await dialog.getByLabel('ไฟล์').selectOption('jpeg');
  const jpg = await save(page, /^atlasscrap-story-2024\.jpg$/);
  expect(jpg.subarray(0, 2).toString('hex')).toBe('ffd8');
  expect(jpg.includes(Buffer.from('Exif'))).toBe(false);

  // share sheet gets the pre-made file
  await dialog.getByRole('button', { name: 'แชร์…' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { shared?: string }).shared))
    .toBe('atlasscrap-story-2024.jpg image/jpeg');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('share from the passport card starts from the map on screen', async ({ page }) => {
  await page.goto('/#/map/THA');
  await seedTrips(page, [{ startDate: '2024', regionIds: ['TH-50'] }]);
  await page.reload();
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await page.locator('.legend').getByRole('button', { name: 'แชร์ภาพ' }).click();
  const dialog = page.getByRole('dialog', { name: 'แชร์ภาพ' });
  await expect(dialog.getByRole('button', { name: 'ไทย', exact: true }).first()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await save(page, /^atlasscrap-story-all\.png$/);
});
