import { expect, test } from './fixtures';

type Page = import('@playwright/test').Page;

test('cold load: the world map is interactive within 2 s (AC-Q1)', async ({ page }) => {
  const t0 = Date.now();
  await page.goto('/');
  await expect(page.locator('path.region')).toHaveCount(240);
  await page.locator('path.region[data-id="AUS"]').hover();
  await expect(page.locator('.tip')).toBeVisible();
  const ms = Date.now() - t0;
  console.log('cold load to interactive', ms, 'ms');
  expect(ms).toBeLessThan(2000);
});

/** Adds `n` distinct synthetic JPEGs (made in the page) plus optional fixture files to the open trip. */
async function addPhotos(page: Page, n: number, seed: number, fixtures: string[] = []) {
  await page.evaluate(
    async ({ n, seed }) => {
      const dt = new DataTransfer();
      for (let i = 0; i < n; i++) {
        const c = new OffscreenCanvas(1600, 1200);
        const g = c.getContext('2d')!;
        g.fillStyle = `hsl(${(seed * 97 + i * 37) % 360} 60% 55%)`;
        g.fillRect(0, 0, 1600, 1200);
        g.fillStyle = '#fff';
        g.fillRect((i * 131) % 1400, (seed * 71) % 1000, 200, 200);
        dt.items.add(
          new File([await c.convertToBlob({ type: 'image/jpeg' })], `s${seed}-${i}.jpg`),
        );
      }
      const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { n, seed },
  );
  if (fixtures.length)
    await page
      .locator('input[type=file]')
      .setInputFiles(fixtures.map((f) => `tests/fixtures/${f}`));
}

test('DoD 3: 3 trips, 30 photos (2 HEIC), export, clear, import: everything back', async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  await page.addInitScript(
    () => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker,
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();

  const trips = [
    { regions: 'TH-50,TH-57', year: '2562', photos: 9, extra: ['gps.heic'] },
    { regions: 'CN-GD', year: '2565', photos: 9, extra: ['gps.heic', 'gps-rotated.jpg'] },
    { regions: 'JPN', year: '2567', photos: 9, extra: [] },
  ];
  for (const [k, trip] of trips.entries()) {
    await page.goto(`/#/trip/new?regions=${trip.regions}`);
    await page.getByLabel('ปี (พ.ศ.)').first().fill(trip.year);
    await page.getByLabel('ชื่อทริป').fill(`ทริป ${k + 1}`);
    await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
    await addPhotos(page, trip.photos, k, trip.extra);
    await expect(page.locator('.grid > li')).toHaveCount(trip.photos + trip.extra.length, {
      timeout: 60_000,
    });
    await page.getByLabel('คำบรรยายรูปที่ 1', { exact: true }).fill(`รูปแรกของทริป ${k + 1}`);
    await page.getByRole('button', { name: 'ตั้งรูปที่ 2 เป็นปก', exact: true }).click();
  }
  const total = trips.reduce((n, t) => n + t.photos + t.extra.length, 0);
  expect(total).toBe(30);

  await page.goto('/#/settings');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export แบ็กอัป (.zip)' }).click();
  const zip = `${info.outputDir}/dod.zip`;
  await (await download).saveAs(zip);

  await page.getByRole('button', { name: 'ล้างข้อมูลทั้งหมด' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ล้างข้อมูล', exact: true }).click();
  await expect(page.getByRole('region', { name: 'ยินดีต้อนรับสู่ AtlasScrap' })).toBeVisible();
  await expect(page.getByText('0/195 ประเทศ')).toBeVisible();

  await page.getByRole('link', { name: 'กู้คืนจากแบ็กอัป' }).click();
  await page.locator('input[type=file][accept*=zip]').setInputFiles(zip);
  await expect(page.getByText(`ไฟล์นี้มีทริป 3 ทริป, รูป ${total} รูป`, { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'นำเข้า', exact: true }).click();
  await expect(page.getByText(/^นำเข้าเสร็จแล้ว/)).toBeVisible({ timeout: 60_000 });

  await page.goto('/#/map');
  await expect(page.getByText(/^3\/195 ประเทศ/)).toBeVisible(); // THA, CHN, JPN visited
  for (const [k, trip] of trips.entries()) {
    const first = trip.regions.split(',')[0];
    const parent = first.length === 3 ? null : first.startsWith('TH') ? 'THA' : 'CHN';
    await page.goto(parent ? `/#/map/${parent}?r=${first}` : `/#/map?r=${first}`);
    await page
      .getByRole('complementary')
      .getByRole('link', { name: new RegExp(`ทริป ${k + 1}`) })
      .click();
    const cards = page.locator('.grid > li');
    await expect(cards).toHaveCount(trip.photos + trip.extra.length);
    await expect(page.getByLabel('คำบรรยายรูปที่ 1', { exact: true })).toHaveValue(
      `รูปแรกของทริป ${k + 1}`,
    );
    await expect(cards.nth(1).locator('.badge')).toHaveText('ปก');
    for (const img of await cards.locator('img').all()) {
      await expect(img).toHaveJSProperty('complete', true);
      expect(await img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
    }
  }
});
