import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { seedTrips } from './seed';

test.use({
  allowedOrigins: ['https://accounts.google.com', 'https://www.googleapis.com'],
  allowedErrors: [/Failed to load resource/], // errors Google answers on purpose below
});

type Mode = 'ok' | 'late' | 'closed' | 'blocked' | 'unticked';
type Stored = { id: string; meta: Record<string, unknown>; body: Buffer; trashed?: boolean };

/** Google as the browser sees it: the sign-in script and the Drive API, answered here. */
async function fakeGoogle(page: Page) {
  const google = {
    files: [] as Stored[],
    mode: 'ok' as Mode,
    signIns: 0,
    asked: [] as { prompt?: string; login_hint?: string }[],
    requests: 0,
    fail: undefined as ((url: string, method: string) => [number, string] | undefined) | undefined,
  };
  await page.exposeFunction('googleMode', (o: (typeof google.asked)[0]) => {
    google.signIns++;
    google.asked.push(o);
    return google.mode;
  });
  await page.route('https://accounts.google.com/**', (route) => {
    google.requests++;
    return route.fulfill({
      contentType: 'text/javascript',
      body: `window.google = { accounts: { oauth2: {
        initTokenClient: (c) => ({ requestAccessToken: async (o) => {
          if (!navigator.userActivation.isActive) return c.error_callback({ type: 'popup_failed_to_open' });
          const mode = await window.googleMode(o);
          if (mode === 'closed') return c.error_callback({ type: 'popup_closed' });
          if (mode === 'blocked') return c.error_callback({ type: 'popup_failed_to_open' });
          if (mode === 'late') await new Promise((r) => (window.answer = r));
          c.callback({ access_token: 'tok', expires_in: 3599, scope: mode === 'unticked' ? '' : c.scope });
        } }),
        hasGrantedAllScopes: (r, s) => r.scope === s,
      } } };`,
    });
  });
  let meta: Record<string, unknown> = {};
  let received = Buffer.alloc(0);
  await page.route('https://www.googleapis.com/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'location, range',
    };
    const json = (body: unknown, headers = {}) =>
      route.fulfill({ json: body, headers: { ...cors, ...headers } });
    const bad = google.fail?.(req.url(), req.method());
    if (bad)
      return route.fulfill({
        status: bad[0],
        json: { error: { errors: [{ reason: bad[1] }] } },
        headers: cors,
      });
    if (url.pathname === '/session') {
      const [, from, to, total] = req.headers()['content-range'].match(/(\d+)-(\d+)\/(\d+)/)!;
      received = Buffer.concat([received.subarray(0, Number(from)), req.postDataBuffer()!]);
      expect(received.length).toBe(Number(to) + 1);
      if (received.length < Number(total))
        return route.fulfill({ status: 308, headers: { ...cors, range: `bytes=0-${to}` } });
      const file = { id: `f${google.files.length}`, meta, body: received };
      google.files.unshift(file);
      return json({ id: file.id, size: total });
    }
    expect(req.headers()['authorization']).toBe('Bearer tok');
    if (url.pathname.startsWith('/upload/')) {
      meta = req.postDataJSON();
      received = Buffer.alloc(0);
      return json({}, { location: 'https://www.googleapis.com/session?upload_id=secret' });
    }
    if (url.pathname === '/drive/v3/about')
      return json({ user: { emailAddress: 'someone@example.com' } });
    const id = url.pathname.split('/files/')[1];
    if (!id && req.method() === 'GET') {
      const kind = url.searchParams.get('q')!.match(/value='(\w+)'/)![1];
      return json({
        files: google.files
          .filter(
            (f) =>
              !f.trashed && (f.meta.appProperties as { atlasscrap: string }).atlasscrap === kind,
          )
          .map((f) => ({
            id: f.id,
            name: f.meta.name,
            size: String(f.body.length),
            createdTime: '2026-12-24T03:00:00Z',
            appProperties: f.meta.appProperties,
          })),
      });
    }
    if (req.method() === 'POST') {
      google.files.push({ id: 'folder', meta: req.postDataJSON(), body: Buffer.alloc(0) });
      return json({ id: 'folder' });
    }
    const file = google.files.find((f) => f.id === id)!;
    if (req.method() === 'PATCH') {
      file.trashed = true;
      return json({ id });
    }
    const [, from, to] = req.headers()['range'].match(/(\d+)-(\d+)/)!;
    return route.fulfill({
      status: 206,
      body: file.body.subarray(Number(from), Number(to) + 1),
      headers: cors,
    });
  });
  return google;
}

const section = (page: Page) => page.getByRole('region', { name: 'แบ็กอัปบน Google Drive' });
const chip = (page: Page) => page.locator('header .chip');
const press = (page: Page, name: string | RegExp) =>
  section(page).getByRole('button', { name }).click();
const connect = (page: Page) => press(page, 'เข้าสู่ระบบด้วย Google');

test('back up to Drive, clear this browser, restore from Drive', async ({ page }) => {
  const google = await fakeGoogle(page);
  await page.goto('/#/settings');
  await seedTrips(page, [{ startDate: '2024-05', regionIds: ['TH-50'], title: 'ทริปสำรอง' }]);
  await expect(section(page)).toBeVisible();
  expect(google.requests).toBe(0); // nothing of Google's before the user asks
  await connect(page);
  await expect(section(page)).toContainText('ยังไม่มีแบ็กอัปใน Drive');
  await press(page, 'แบ็กอัปขึ้น Drive');
  await expect(section(page).getByRole('status')).toContainText('แบ็กอัปขึ้น Drive เรียบร้อย');
  await expect(page.getByText(/^แบ็กอัปล่าสุด/)).toBeVisible();
  await expect(section(page).getByRole('listitem')).toHaveCount(1);
  await expect(section(page).getByRole('listitem')).toContainText('เบราว์เซอร์นี้');
  expect(google.signIns).toBe(1);
  const axe = await new AxeBuilder({ page: page as never }).analyze();
  expect(axe.violations).toEqual([]);
  // the sign-in is not kept anywhere
  expect(
    await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })),
  ).not.toContain('tok"');

  await page.getByRole('button', { name: 'ล้างข้อมูลทั้งหมด' }).click();
  const cleared = page.waitForEvent('load'); // the app reloads itself
  await page.getByRole('dialog').getByRole('button', { name: 'ล้างข้อมูล', exact: true }).click();
  await cleared;
  await page.goto('/#/settings');
  await connect(page);
  await expect(section(page).getByRole('listitem')).not.toContainText('เบราว์เซอร์นี้');
  await press(page, /^กู้คืน:/);
  await expect(page.locator('.summary')).toContainText('1');
  await page.getByRole('button', { name: 'นำเข้า', exact: true }).click();
  await expect(page.getByText(/^นำเข้าเสร็จแล้ว/)).toBeVisible();
  await page.goto('/#/trip/00000000-0000-4000-9000-000000000001');
  await expect(page.getByLabel('ชื่อทริป')).toHaveValue('ทริปสำรอง');
});

test('sign-in problems say what to do, and the next press works', async ({ page }) => {
  const google = await fakeGoogle(page);
  await page.goto('/#/settings');
  google.mode = 'closed';
  await connect(page);
  await expect(section(page).getByRole('alert')).toContainText('ถูกปิดก่อนเสร็จ');
  google.mode = 'blocked';
  await connect(page);
  await expect(section(page).getByRole('alert')).toContainText('อนุญาต popup');
  google.mode = 'unticked';
  await connect(page);
  await expect(section(page).getByRole('alert')).toContainText('ยังไม่ได้รับสิทธิ์');
  google.mode = 'ok';
  google.fail = () => [403, 'accessNotConfigured'];
  await connect(page);
  await expect(section(page).getByRole('alert')).toContainText('ยังใช้ Google Drive ไม่ได้');
  google.fail = undefined;
  await press(page, 'ลองอีกครั้ง');
  await expect(section(page)).toContainText('ยังไม่มีแบ็กอัปใน Drive');
  await expect(section(page).getByRole('button', { name: 'แบ็กอัปขึ้น Drive' })).toBeVisible();
  await expect(section(page).getByRole('alert')).toHaveCount(0);
});

test('a failed upload is never noted as a backup; failed tidying does not spoil a good one', async ({
  page,
}) => {
  const google = await fakeGoogle(page);
  await page.goto('/#/settings');
  await seedTrips(page, [{ startDate: '2024-05', regionIds: ['TH-50'] }]);
  await connect(page);
  google.fail = (url) => (url.includes('/session') ? [403, 'storageQuotaExceeded'] : undefined);
  await press(page, 'แบ็กอัปขึ้น Drive');
  await expect(section(page).getByRole('alert')).toContainText('Google Drive เต็ม');
  await expect(page.getByText(/^แบ็กอัปล่าสุด/)).toHaveCount(0);

  google.fail = (_, method) => (method === 'PATCH' ? [403, 'x'] : undefined);
  for (let i = 1; i <= 6; i++) {
    await press(page, 'แบ็กอัปขึ้น Drive');
    await expect(section(page).getByRole('listitem')).toHaveCount(i);
  }
  await expect(section(page).getByRole('alert')).toHaveCount(0);
  await expect(page.getByText(/^แบ็กอัปล่าสุด/)).toBeVisible();
  google.fail = undefined;
  await press(page, 'แบ็กอัปขึ้น Drive');
  await expect(section(page).getByRole('listitem')).toHaveCount(5);
  expect(google.files.filter((f) => f.trashed)).toHaveLength(2);
});

test('an expired sign-in during a download: sign in again and it goes on', async ({ page }) => {
  const google = await fakeGoogle(page);
  await page.goto('/#/settings');
  await seedTrips(page, [{ startDate: '2024-05', regionIds: ['TH-50'] }]);
  await connect(page);
  await press(page, 'แบ็กอัปขึ้น Drive');
  await expect(section(page).getByRole('listitem')).toHaveCount(1);
  google.fail = (url) => (url.includes('alt=media') ? [401, 'authError'] : undefined);
  await press(page, /^กู้คืน:/);
  await expect(section(page).getByRole('alert')).toContainText('หมดอายุ');
  google.fail = undefined;
  await expect(section(page)).toContainText('ยังไม่ได้เข้าสู่ระบบ'); // and the top bar agrees
  await expect(chip(page)).toHaveText('เข้าสู่ระบบ');
  await press(page, 'ดาวน์โหลดต่อ');
  await expect(page.locator('.summary')).toBeVisible();
  expect(google.signIns).toBe(2);
});

test('phone: the Drive section fits', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await fakeGoogle(page);
  await page.goto('/#/settings');
  await connect(page);
  await press(page, 'แบ็กอัปขึ้น Drive');
  await expect(section(page).getByRole('listitem')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const box = (await section(page).getByRole('listitem').boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(320);
});

test('phone: a restore pressed low in the list shows its progress, and what is wrong with a file', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 664 });
  const google = await fakeGoogle(page);
  await page.goto('/#/settings');
  await connect(page);
  for (let i = 1; i <= 5; i++) {
    await press(page, 'แบ็กอัปขึ้น Drive');
    await expect(section(page).getByRole('listitem')).toHaveCount(i);
  }
  const last = section(page).getByRole('listitem').last().getByRole('button');
  google.fail = (url) => (url.includes('alt=media') ? [404, 'notFound'] : undefined);
  await last.click();
  await expect(section(page).getByRole('alert')).toBeInViewport();
  await expect(section(page).getByRole('listitem')).toHaveCount(4); // the lost file is gone

  google.fail = undefined;
  google.files.forEach((f) => f.body.fill(0)); // damaged in Drive
  await last.click();
  const alert = page.getByRole('region', { name: 'แบ็กอัป', exact: true }).getByRole('alert');
  await expect(alert).toBeFocused();
  await expect(alert).toBeInViewport();
});

test('cancel stops an upload at once and leaves no backup', async ({ page }) => {
  const google = await fakeGoogle(page);
  await page.goto('/#/settings');
  await connect(page);
  google.fail = (url) => (url.includes('/session') ? [503, ''] : undefined); // keeps retrying
  await press(page, 'แบ็กอัปขึ้น Drive');
  await expect(section(page).getByRole('status')).toContainText('กำลังส่งขึ้น Drive');
  await press(page, 'ยกเลิก');
  await expect(section(page).getByRole('status')).toHaveText('ยกเลิกแล้ว', { timeout: 1000 });
  expect(google.files.filter((f) => f.id !== 'folder')).toHaveLength(0);
});

test('the top bar shows whether you are signed in, on every page', async ({ page }) => {
  const google = await fakeGoogle(page);
  await page.goto('/#/stats');
  await expect(chip(page)).toHaveText('เข้าสู่ระบบ');
  await chip(page).click();
  const card = page.getByRole('dialog', { name: 'บัญชี Google' });
  await expect(card).toContainText('ยังไม่ได้เข้าสู่ระบบ');
  await expect(card).toContainText('ใช้แอปได้ครบโดยไม่ต้องเข้าสู่ระบบ');
  expect(google.requests).toBe(0); // looking is not signing in
  let axe = await new AxeBuilder({ page: page as never }).analyze();
  expect(axe.violations).toEqual([]);

  google.mode = 'closed';
  await card.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' }).click();
  await expect(card.getByRole('alert')).toContainText('ถูกปิดก่อนเสร็จ');
  await expect(chip(page)).toHaveText('เข้าสู่ระบบ');
  google.mode = 'ok';
  await card.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' }).click();
  await expect(chip(page)).toHaveText('เข้าสู่ระบบแล้ว');
  await expect(card).toContainText('someone@example.com');
  await expect(card.getByRole('link', { name: 'แบ็กอัปและกู้คืน' })).toBeFocused();
  axe = await new AxeBuilder({ page: page as never }).analyze();
  expect(axe.violations).toEqual([]);

  // Settings knows it already: no second sign-in
  await card.getByRole('link', { name: 'แบ็กอัปและกู้คืน' }).click();
  await expect(card).toBeHidden();
  await expect(section(page)).toContainText('เข้าสู่ระบบแล้ว: someone@example.com');
  await expect(section(page)).toContainText('ยังไม่มีแบ็กอัปใน Drive');
  await page.goto('/#/map');
  await expect(chip(page)).toHaveText('เข้าสู่ระบบแล้ว');
  expect(google.signIns).toBe(2);

  // a refresh ends the connection, but the account is remembered: one press
  await page.reload();
  await expect(chip(page)).toHaveText('เข้าสู่ระบบ');
  await chip(page).click();
  await expect(card).toContainText('someone@example.com');
  await card.getByRole('button', { name: 'เชื่อมต่ออีกครั้ง' }).click();
  await expect(chip(page)).toHaveText('เข้าสู่ระบบแล้ว');
  expect(google.asked.at(-1)).toEqual({ prompt: '', login_hint: 'someone@example.com' });

  // signing out forgets it
  await card.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await expect(chip(page)).toHaveText('เข้าสู่ระบบ');
  await expect(card.getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeFocused();
  await page.reload();
  await chip(page).click();
  await expect(card).toContainText('ยังไม่ได้เข้าสู่ระบบ');
  await expect(card).not.toContainText('someone@example.com');
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
  await expect(chip(page)).toBeFocused();
});

test('another account can be chosen', async ({ page }) => {
  const google = await fakeGoogle(page);
  await page.goto('/#/settings');
  await connect(page);
  await expect(section(page)).toContainText('someone@example.com');
  await page.reload();
  await press(page, 'ใช้บัญชีอื่น');
  await expect(section(page).getByRole('button', { name: 'แบ็กอัปขึ้น Drive' })).toBeFocused();
  expect(google.asked.at(-1)).toEqual({ prompt: 'select_account' });
});

test('the sign-in ends by itself after about an hour', async ({ page }) => {
  await page.clock.install();
  await fakeGoogle(page);
  await page.goto('/#/settings');
  await connect(page);
  await expect(chip(page)).toHaveText('เข้าสู่ระบบแล้ว');
  await page.clock.fastForward('59:00');
  await expect(chip(page)).toHaveText('เข้าสู่ระบบ');
  await expect(section(page)).toContainText('ยังไม่ได้เข้าสู่ระบบ');
});

test('restore: "replace" removes what was added after the backup, "merge" keeps it', async ({
  page,
}) => {
  await fakeGoogle(page);
  await page.goto('/#/settings');
  const first = { startDate: '2024-05', regionIds: ['TH-50'], title: 'ก่อนแบ็กอัป' };
  const later = { startDate: '2025-05', regionIds: ['JP-13'], title: 'หลังแบ็กอัป' };
  await seedTrips(page, [first]);
  await connect(page);
  await press(page, 'แบ็กอัปขึ้น Drive');
  await expect(section(page).getByRole('listitem')).toHaveCount(1);
  await seedTrips(page, [first, later]);

  const titles = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((res) => {
          const open = indexedDB.open('atlasscrap');
          open.onsuccess = () => {
            const all = open.result.transaction('trips').objectStore('trips').getAll();
            all.onsuccess = () => {
              open.result.close();
              res(all.result.map((x: { title: string }) => x.title));
            };
          };
        }),
    );
  await press(page, /^กู้คืน:/);
  await page.getByRole('button', { name: 'นำเข้า', exact: true }).click();
  await expect(page.getByText(/^นำเข้าเสร็จแล้ว/)).toBeVisible();
  expect(await titles()).toEqual(['ก่อนแบ็กอัป', 'หลังแบ็กอัป']);

  await press(page, /^กู้คืน:/);
  await expect(page.getByRole('button', { name: 'นำเข้า', exact: true })).toBeInViewport({
    ratio: 1,
  });
  await page.getByLabel(/แทนที่ทั้งหมด/).check();
  await page.getByRole('button', { name: 'นำเข้า', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'แทนที่', exact: true }).click();
  await expect(page.getByText(/^นำเข้าเสร็จแล้ว/)).toBeVisible();
  expect(await titles()).toEqual(['ก่อนแบ็กอัป']);
});

test('an answer from Google after a cancel or a sign-out signs nobody in', async ({ page }) => {
  const google = await fakeGoogle(page);
  const answer = () => page.evaluate(() => (window as unknown as { answer(): void }).answer());
  await page.goto('/#/settings');
  google.mode = 'late';
  await connect(page);
  await expect.poll(() => google.signIns).toBe(1);
  await press(page, 'ยกเลิก');
  await expect(section(page).getByRole('button', { name: 'เข้าสู่ระบบด้วย Google' })).toBeFocused();
  await answer();
  // the next press asks Google again instead of using the late answer
  google.mode = 'ok';
  await connect(page);
  await expect(chip(page)).toHaveText('เข้าสู่ระบบแล้ว');
  expect(google.signIns).toBe(2);
});

test('signing out in the top bar stops an upload', async ({ page }) => {
  const google = await fakeGoogle(page);
  await page.goto('/#/settings');
  await connect(page);
  await expect(section(page)).toContainText('ยังไม่มีแบ็กอัปใน Drive');
  google.fail = (url) => (url.includes('/session') ? [503, ''] : undefined); // keeps retrying
  await press(page, 'แบ็กอัปขึ้น Drive');
  await expect(section(page).getByRole('status')).toContainText(['กำลังส่งขึ้น Drive']);
  await chip(page).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ออกจากระบบ' }).click();
  await page.keyboard.press('Escape');
  await expect(section(page).locator('progress')).toHaveCount(0);
  await expect(section(page)).toContainText('ยังไม่ได้เข้าสู่ระบบ');
  await expect(section(page).getByRole('listitem')).toHaveCount(0);
  expect(google.files.filter((f) => f.id !== 'folder')).toHaveLength(0);
});
