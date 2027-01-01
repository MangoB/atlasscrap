import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

test('backup reminder after the first trip, "later" hides it (AC-B5)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await expect(page.getByText('ยังไม่เคยแบ็กอัป')).toHaveCount(0); // no trip yet

  await page.goto('/#/trip/new?regions=JPN');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2019');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await page.goto('/#/map');
  const reminder = page.getByRole('status').filter({ hasText: 'ยังไม่เคยแบ็กอัป' });
  await expect(reminder).toBeVisible();
  const { violations } = await new AxeBuilder({ page: page as unknown as AxePage })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  expect(violations.map((v) => v.id)).toEqual([]); // "back up now" link keeps white text (AC-Q2)
  await reminder.getByRole('button', { name: 'ภายหลัง' }).click();
  await expect(reminder).toHaveCount(0);
  await page.reload();
  await expect(page.locator('path.region').first()).toBeVisible();
  await expect(page.getByText('ยังไม่เคยแบ็กอัป ข้อมูลอยู่ใน')).toHaveCount(0);
});

test('settings: era, language, storage, credits, clear all (AC-B6, AC-L1)', async ({ page }) => {
  await page.goto('/#/trip/new?regions=JPN');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2019');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();

  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { name: 'ตั้งค่า', level: 1 })).toBeVisible();
  await expect(page.getByText(/^ใช้ไป \d+ (MB|GB) จาก/)).toBeVisible();
  await expect(page.getByText('Natural Earth')).toBeVisible();
  const { violations } = await new AxeBuilder({ page: page as unknown as AxePage }).analyze();
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);

  await expect(page.getByLabel('คริสต์ศักราช (ค.ศ.)')).toBeChecked(); // default
  await page.getByLabel('พุทธศักราช (พ.ศ.)').check();
  await page.goto('/#/map?r=JPN');
  const trips = page.getByRole('complementary').getByRole('region', { name: 'ทริปที่นี่' });
  await expect(trips.getByRole('link', { name: /^(?!เปิดอัลบั้ม)/ })).toHaveText('ญี่ปุ่น · 2562');

  await page.goto('/#/settings');
  await page.getByLabel('English').check();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Clear all data' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear all data?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Clear data' }).click();
  await expect(page).toHaveURL(/#\/map$/);
  await expect(page.getByRole('region', { name: "Hi! Let's collect some stamps" })).toBeVisible();
  await expect(page.getByText('0/195 countries')).toBeVisible();
});

test('storage almost full and not persisted: warnings and a way to ask (AC-B6)', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const s = navigator.storage;
    s.estimate = async () => ({ usage: 850 * 1024 ** 2, quota: 1000 * 1024 ** 2 });
    s.persisted = async () => false;
    s.persist = async () => false;
  });
  await page.goto('/#/settings');
  await expect(page.getByRole('alert')).toHaveText(/พื้นที่ใกล้เต็มแล้ว \(เกิน 80%\)/);
  await expect(page.getByText(/เบราว์เซอร์อาจลบข้อมูลนี้เอง/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'ขอให้เก็บถาวร' })).toBeVisible();
});

test('clearing in one tab tells the other tab to reload', async ({ page, context }) => {
  await page.goto('/#/settings');
  const other = await context.newPage();
  await other.goto('/#/map');
  await expect(other.locator('path.region').first()).toBeVisible();
  await page.getByRole('button', { name: 'ล้างข้อมูลทั้งหมด' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'ล้างข้อมูล', exact: true }).click();
  await expect(page).toHaveURL(/#\/map$/);
  await expect(other.getByText(/ข้อมูลถูกล้างหรืออัปเดตในแท็บอื่น/)).toBeVisible();
});
