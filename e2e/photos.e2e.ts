import { expect, test } from './fixtures';

// Runs the real worker + libheif under the production headers (served by wrangler dev from dist/).
const FIX = 'tests/fixtures/';

async function run(page: import('@playwright/test').Page, files: string[]) {
  await page.goto('/e2e/lab/photos.html');
  await page.locator('input').setInputFiles(files.map((f) => FIX + f));
  await expect(page.locator('body')).toHaveAttribute('data-results', /.+/, { timeout: 60_000 });
  return JSON.parse((await page.locator('body').getAttribute('data-results'))!);
}

test('JPEG and HEIC are re-encoded, rotated, sized and stripped of EXIF/GPS (AC-P4, R10)', async ({
  page,
}) => {
  const [jpg, heic, png] = await run(page, ['gps-rotated.jpg', 'gps.heic', 'plain.png']);
  expect(jpg).toMatchObject({
    mime: 'image/webp',
    width: 1536,
    height: 2048,
    display: [1536, 2048],
    thumb: [384, 512],
    takenAt: '2024:03:10 14:23:45',
    exif: false,
  });
  expect(heic).toMatchObject({
    mime: 'image/webp',
    width: 2016,
    height: 1512,
    thumb: [512, 384],
    exif: false,
  });
  expect(png).toMatchObject({ mime: 'image/webp', exif: false });
});

test('broken and unsupported files fail one by one (AC-P2)', async ({ page }) => {
  const results = await run(page, ['truncated.heic', 'not-an-image.jpg']);
  expect(results.map((r: { code: string }) => r.code)).toEqual(['heic-failed', 'unreadable']);
});

test('libheif loads only for HEIC', async ({ page }) => {
  const wasm: string[] = [];
  page.on('request', (r) => /\.wasm$|heic-.*\.js$/.test(r.url()) && wasm.push(r.url()));
  await run(page, ['gps-rotated.jpg']);
  expect(wasm).toEqual([]);
});

test('HEIC shows heic-failed when libheif cannot load (AC-P2)', async ({ page }) => {
  await page.route(/\.wasm$/, (route) => route.abort());
  const [heic] = await run(page, ['gps.heic']);
  expect(heic.code).toBe('heic-failed');
});
