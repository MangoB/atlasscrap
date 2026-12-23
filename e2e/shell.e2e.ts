import { expect, test } from './fixtures';

test('serves security headers', async ({ request }) => {
  const res = await request.get('/');
  const h = res.headers();
  const csp = Object.fromEntries(
    h['content-security-policy'].split(';').map((d) => {
      const [name, ...values] = d.trim().split(/\s+/);
      return [name, values.join(' ')];
    }),
  );
  expect(csp).toEqual({
    'default-src': "'none'",
    'script-src': "'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client",
    'style-src': "'self'",
    'img-src': "'self' blob:",
    'font-src': "'self'",
    'connect-src': "'self' https://www.googleapis.com",
    'worker-src': "'self'",
    'manifest-src': "'self'",
    'base-uri': "'none'",
    'form-action': "'none'",
    'object-src': "'none'",
    'frame-ancestors': "'none'",
  });
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['referrer-policy']).toBe('no-referrer');
  expect(h['permissions-policy']).toBe(
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), browsing-topics=()',
  );
  expect(h['strict-transport-security']).toBe('max-age=31536000');
  expect(h['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
});

test('switches language and keeps <html lang> in sync', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'th');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'EN', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('routes by hash', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { name: 'ตั้งค่า' })).toBeVisible();
  await page.goto('/#/trip/new');
  await expect(page.getByRole('heading', { name: 'ทริป' })).toBeVisible();
});
