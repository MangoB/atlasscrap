import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';

type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];

test('backup reminder after the first trip, "later" hides it (AC-B5)', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await expect(page.getByText('ยังไม่เคยแบ็กอัป')).toHaveCount(0); // no trip yet

  await page.goto('/#/trip/new?regions=JPN');
  await page.getByLabel('ปี (พ.ศ.)').first().fill('2562');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await page.goto('/#/map');
  const reminder = page.getByRole('status').filter({ hasText: 'ยังไม่เคยแบ็กอัป' });
  await expect(reminder).toBeVisible();
  await reminder.getByRole('button', { name: 'ภายหลัง' }).click();
  await expect(reminder).toHaveCount(0);
  await page.reload();
  await expect(page.locator('path.region').first()).toBeVisible();
  await expect(page.getByText('ยังไม่เคยแบ็กอัป ข้อมูลอยู่ใน')).toHaveCount(0);
});

test('settings: era, language, storage, credits, clear all (AC-B6, AC-L1)', async ({ page }) => {
  await page.goto('/#/trip/new?regions=JPN');
  await page.getByLabel('ปี (พ.ศ.)').first().fill('2562');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();

  await page.goto('/#/settings');
  await expect(page.getByRole('heading', { name: 'ตั้งค่า', level: 1 })).toBeVisible();
  await expect(page.getByText(/^ใช้ไป \d+ (MB|GB) จาก/)).toBeVisible();
  await expect(page.getByText('Natural Earth')).toBeVisible();
  const { violations } = await new AxeBuilder({ page: page as unknown as AxePage }).analyze();
  expect(violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''))).toEqual([]);

  await page.getByLabel('คริสต์ศักราช (ค.ศ.)').check();
  await page.goto('/#/map?r=JPN');
  const trips = page.getByRole('complementary').getByRole('region', { name: 'ทริปที่นี่' });
  await expect(trips.getByRole('link')).toHaveText('ญี่ปุ่น · 2019');

  await page.goto('/#/settings');
  await page.getByLabel('English').check();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

  await page.getByRole('button', { name: 'Clear all data' }).click();
  const dialog = page.getByRole('dialog', { name: 'Clear all data?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Clear data' }).click();
  await expect(page).toHaveURL(/#\/map$/);
  await expect(page.getByRole('region', { name: 'Welcome to AtlasScrap' })).toBeVisible();
  await expect(page.getByText('0/195 countries')).toBeVisible();
});
