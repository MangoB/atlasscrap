import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

test.use({ serviceWorkers: 'allow' });

/** The app is stored on the device and the page is under the service worker. */
const offlineReady = (page: Page) =>
  page.waitForFunction(
    async () =>
      (await navigator.serviceWorker.ready).active?.state === 'activated' &&
      !!navigator.serviceWorker.controller,
  );
const fixture = (name: string) =>
  fileURLToPath(new URL(`../tests/fixtures/${name}`, import.meta.url));
const wasmCache = (page: Page) =>
  page.evaluate(async () => (await (await caches.open('wasm')).keys()).map((r) => r.url));

test('offline after the first visit: maps, settings, stats, and a trip is saved', async ({
  page,
  context,
}) => {
  // Playwright cannot drive the native save picker: use the download path
  await page.addInitScript(
    () => delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker,
  );
  await page.goto('/#/map');
  await offlineReady(page);
  await context.setOffline(true);

  // never opened online: Thailand, Japan, the trip page, statistics, settings
  await page.goto('/#/map/THA');
  await expect(page.locator('path.region')).toHaveCount(77);
  await page.goto('/#/map/JPN');
  await expect(page.locator('path.region')).toHaveCount(47);
  await page.goto('/#/trip/new?regions=JP-01');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2024');
  await expect(page.locator('.save-state')).toContainText('บันทึกแล้ว');

  await page.reload(); // the page itself comes from the device
  await expect(page.getByRole('list', { name: 'พื้นที่' })).toContainText('ฮอกไกโด');
  await page.locator('input[type=file]').first().setInputFiles(fixture('plain.png'));
  await expect(page.locator('main img').first()).toBeVisible();

  await page.goto('/#/stats');
  await expect(page.locator('[data-tile=JPN] .num')).toHaveText('1/47');
  await page.goto('/#/settings');
  await expect(page.getByText('พร้อมใช้งานออฟไลน์แล้ว')).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'ส่งออกแบ็กอัป (.zip)' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);

  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible();
  await page.goto('/?openExternalBrowser=1'); // links from chat apps carry a query
  await expect(page.locator('path.region').first()).toBeVisible();
});

test('the CSP holds for pages served from the device', async ({ page, context }) => {
  await page.goto('/');
  await offlineReady(page);
  await context.setOffline(true);
  for (const path of ['/', '/privacy']) {
    const res = await page.goto(path);
    expect(res!.fromServiceWorker()).toBe(true);
    expect(res!.headers()['content-security-policy']).toContain("default-src 'none'");
  }
});

test('other documents are not replaced by the app', async ({ page }) => {
  await page.goto('/');
  await offlineReady(page);
  await page.goto('/THIRD_PARTY_LICENSES.txt');
  await expect(page.locator('body')).toContainText('Third-party software in AtlasScrap');
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'นโยบายความเป็นส่วนตัว' })).toBeVisible();
});

test('the HEIC decoder is kept after its first use, a missing file never is', async ({
  page,
  context,
}) => {
  await page.goto('/#/trip/new?regions=TH-50');
  await offlineReady(page);
  // the server answers a missing file with index.html and 200
  await page.evaluate(() => fetch('/assets/libheif-gone.wasm'));
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2024');
  await page.locator('input[type=file]').first().setInputFiles(fixture('gps.heic'));
  await expect(page.locator('main img').first()).toBeVisible();
  await expect.poll(() => wasmCache(page)).toEqual([expect.stringMatching(/libheif-(?!gone)/)]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('main img')).toHaveCount(1);
  await page.locator('input[type=file]').first().setInputFiles(fixture('gps.heic'));
  // decoded again without the network (the same photo is held back only after decoding)
  await page.getByRole('button', { name: 'เพิ่มอยู่ดี' }).click();
  await expect(page.locator('main img')).toHaveCount(2);
});

test('installable: manifest, icons and the iPhone steps', async ({ page, request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.headers()['content-type']).toMatch(/^application\/(manifest\+)?json/);
  const { icons } = await res.json();
  for (const { src, sizes } of icons) {
    const png = await (await request.get(src)).body();
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
  }
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS)' }),
  );
  await page.goto('/#/settings');
  const section = page.getByRole('region', { name: 'ติดตั้งเป็นแอป' });
  await expect(section.getByRole('listitem')).toHaveCount(3);
  await expect(section).toContainText('สองที่ไม่ซิงก์กัน');
});

test('the install button uses the prompt the browser offered at startup', async ({ page }) => {
  await page.goto('/#/map');
  await page.evaluate(() =>
    dispatchEvent(
      Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => void (document.title = 'prompted'),
      }),
    ),
  );
  await page.goto('/#/settings');
  const button = page.getByRole('button', { name: 'ติดตั้ง AtlasScrap' });
  await button.click();
  await expect(page).toHaveTitle('prompted');
  await expect(button).toHaveCount(0);
});

// A second "deploy" of dist/ on its own port, so that the other tests keep their server.
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
};
async function serveDist() {
  const site = { version: 1, stop: () => {}, url: '', missing: undefined as RegExp | undefined };
  const server = createServer(async (req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    // like production: a missing file answers with the app's page and 200
    const file = path === '/' || site.missing?.test(path) ? '/index.html' : path;
    try {
      let body: Buffer | string = await readFile(join('dist', file));
      if (file === '/sw.js') body = `${body}\n// version ${site.version}`;
      res.writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'x-version': String(site.version),
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  site.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  site.stop = () => {
    server.closeAllConnections();
    server.close();
  };
  return site;
}

const updated = test.extend<{ site: Awaited<ReturnType<typeof serveDist>> }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the names from this pattern
  site: async ({}, use) => {
    const site = await serveDist();
    await use(site);
    site.stop();
  },
  baseURL: async ({ site }, use) => use(site.url),
});

const checkForUpdate = (page: Page) =>
  page.evaluate(async () => void (await (await navigator.serviceWorker.ready).update()));

updated('a new version waits for the user, in every tab', async ({ page, context, site }) => {
  await page.goto('/#/trip/new?regions=TH-50');
  await offlineReady(page);
  const other = await context.newPage();
  await other.goto(`${site.url}/#/trip/new?regions=TH-51`);
  await other.getByLabel('ชื่อทริป').fill('กำลังพิมพ์');
  await expect(page.getByText('มีเวอร์ชันใหม่')).toHaveCount(0);

  site.version = 2;
  await checkForUpdate(page);
  await expect(page.getByText('มีเวอร์ชันใหม่')).toBeVisible();
  await expect(other.getByText('มีเวอร์ชันใหม่')).toBeVisible();

  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'อัปเดต', exact: true }).click();
  await reloaded;
  await offlineReady(page);
  await expect(page.getByText('มีเวอร์ชันใหม่')).toHaveCount(0);

  // the other tab keeps what is being typed and says why it should reload
  await expect(other.getByText('แอปอัปเดตแล้ว')).toBeVisible();
  await expect(other.getByLabel('ชื่อทริป')).toHaveValue('กำลังพิมพ์');
  await other.getByRole('button', { name: 'ปิดข้อความ' }).click();
  await expect(other.getByText('แอปอัปเดตแล้ว')).toHaveCount(0);
});

updated('an ignored update is offered again on the next visit', async ({ page, site }) => {
  await page.goto('/#/map');
  await offlineReady(page);
  site.version = 2;
  await checkForUpdate(page);
  await page.getByRole('status').getByRole('button', { name: 'ปิดข้อความ' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'อัปเดต', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(async () => !(await navigator.serviceWorker.getRegistration())?.waiting),
    )
    .toBe(true);
});

updated('a wrong answer while installing is never kept', async ({ page, site }) => {
  await page.goto('/#/map');
  await offlineReady(page);
  site.version = 2;
  site.missing = /\.topo\.json$/; // a server that does not have the new files yet
  // a different sw.js lists the same files: drop one so that the update has to fetch it
  await page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const r of await cache.keys()) if (r.url.includes('/geo/JPN')) await cache.delete(r);
    }
  });
  const failed = () =>
    page.evaluate(async () => {
      const reg = (await navigator.serviceWorker.getRegistration())!;
      await reg.update().catch(() => {});
      const w = reg.installing;
      if (w)
        await new Promise<void>((done) =>
          w.addEventListener('statechange', () => done(), { once: true }),
        );
      return w?.state ?? (reg.waiting ? 'waiting' : 'none');
    });
  expect(await failed()).toBe('redundant');
  await page.reload();
  await expect(page.locator('path.region').first()).toBeVisible();

  site.missing = undefined; // the deploy is complete: the next check installs it
  expect(await failed()).toBe('installed');
});
