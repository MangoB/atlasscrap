import { expect, test } from './fixtures';

const region = (page: import('@playwright/test').Page, id: string) =>
  page.locator(`.map-pane path.region[data-id="${id}"], .stage path.region[data-id="${id}"]`);

test('new trip: saved only when valid, CE year, auto-status with undo (AC-T1, AC-T3, AC-S4)', async ({
  page,
}) => {
  await page.goto('/#/map/THA?r=TH-50');
  await page.getByRole('link', { name: 'ทริปใหม่ที่นี่' }).click();
  await expect(page).toHaveURL(/#\/trip\/new\?regions=TH-50$/);
  await expect(page.getByRole('list', { name: 'พื้นที่' })).toContainText('เชียงใหม่');
  await expect(page.locator('.save-state')).toContainText('ยังไม่บันทึก: ใส่ปีที่เริ่มให้ถูกต้อง');
  await expect(page.getByText('บันทึกทริปก่อน แล้วจึงเพิ่มรูปได้')).toBeVisible();

  const year = page.getByLabel('ปี (ค.ศ.)').first();
  await year.fill('2037');
  await expect(page.locator('#date-error')).toContainText('วันที่เริ่มต้องไม่เกินวันนี้');
  await year.fill('2562'); // a BE year typed out of habit
  await expect(page.locator('#date-error')).toContainText('ปีนี้ดูเป็น พ.ศ.');
  await year.fill('2019');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await expect(page).toHaveURL(/#\/trip\/[0-9a-f-]{36}$/);
  await expect(page.getByText('ตั้ง เชียงใหม่ เป็น “เคยไป” แล้ว')).toBeVisible();
  await page.getByRole('button', { name: 'เลิกทำ' }).click();

  await page.getByRole('link', { name: 'กลับไปที่แผนที่' }).click();
  await page.goto('/#/map/THA?r=TH-50');
  await expect(region(page, 'TH-50')).toHaveClass(/none/);
  const trips = page.getByRole('complementary').getByRole('region', { name: 'ทริปที่นี่' });
  await expect(trips.getByRole('link', { name: /^(?!เปิดอัลบั้ม)/ })).toHaveText('เชียงใหม่ · 2019');
});

test('dates, companions, pick on map, autosave, reload (AC-T2, AC-T3, AC-T4, AC-T5)', async ({
  page,
}) => {
  await page.goto('/#/trip/new');
  await expect(page.locator('.save-state')).toContainText('เลือกอย่างน้อย 1 พื้นที่');
  await page.locator('.map-pane path.region').first().waitFor();
  await region(page, 'JPN').dispatchEvent('click');
  await expect(page.getByRole('list', { name: 'พื้นที่' })).toContainText('ญี่ปุ่น');
  await region(page, 'THA').dispatchEvent('click', { detail: 1 });
  await region(page, 'THA').dispatchEvent('click', { detail: 2 });
  await expect(page.locator('.map-pane path.region')).toHaveCount(77);
  await expect(page.getByRole('list', { name: 'พื้นที่' })).not.toContainText('ไทย'); // the drill's first click is undone
  await region(page, 'TH-10').dispatchEvent('click');
  await expect(page.getByRole('list', { name: 'พื้นที่' })).toContainText('กรุงเทพมหานคร');

  await page.getByLabel('ปี (ค.ศ.)').first().fill('2024');
  await page.getByLabel('เดือน').first().selectOption({ label: 'มีนาคม' });
  await page.getByLabel('วัน').first().selectOption('10');
  await page.getByLabel('ปี (ค.ศ.)').nth(1).fill('2024');
  await page.getByLabel('เดือน').nth(1).selectOption({ label: 'กุมภาพันธ์' });
  await expect(page.locator('#date-error')).toHaveText('วันที่จบต้องไม่ก่อนวันที่เริ่ม');
  await page.getByLabel('เดือน').nth(1).selectOption({ label: 'มีนาคม' });

  const comp = page.getByRole('combobox', { name: 'ผู้ร่วมทาง' });
  await comp.fill('Mai, ploy,');
  await comp.fill(' mai ');
  await comp.press('Enter');
  await expect(page.getByRole('list', { name: 'ผู้ร่วมทาง' }).locator('.avatar + span')).toHaveText([
    'Mai',
    'ploy',
  ]);

  await page.getByLabel('บันทึก', { exact: true }).fill('ทะเลสวย');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('บันทึก', { exact: true })).toHaveValue('ทะเลสวย');
  await expect(page.getByLabel('ปี (ค.ศ.)').first()).toHaveValue('2024');
  await expect(page.getByRole('list', { name: 'ผู้ร่วมทาง' }).locator('.avatar + span')).toHaveText([
    'Mai',
    'ploy',
  ]);
  await expect(page.getByLabel('ชื่อทริป')).toHaveAttribute('placeholder', /ญี่ปุ่น, กรุงเทพมหานคร · 2024/);
});

test('delete asks first, focuses cancel, reverts only trip-made statuses (AC-T5, AC-S5)', async ({
  page,
}) => {
  await page.goto('/#/map?r=KOR');
  await page.getByRole('complementary').getByLabel('เคยไป').check(); // set by hand
  await page.goto('/#/trip/new?regions=JPN,KOR');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2017');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await page.getByRole('button', { name: 'ลบทริป' }).click();
  const dialog = page.getByRole('dialog', { name: 'ลบทริปนี้?' });
  await expect(dialog).toContainText('รูป 0 รูป');
  await expect(dialog.getByRole('button', { name: 'ยกเลิก' })).toBeFocused();
  await dialog.getByRole('button', { name: 'ลบ', exact: true }).click();
  await expect(page).toHaveURL(/#\/map$/);
  await expect(page.locator('path.region[data-id="JPN"]')).toHaveClass(/none/); // only the trip made it visited
  await expect(page.locator('path.region[data-id="KOR"]')).toHaveClass(/visited/);
  await page.goto('/#/map?r=JPN');
  await expect(page.getByText('ยังไม่มีทริปที่นี่')).toBeVisible();
});

test('removing the last place right after an edit never saves an empty trip (AC-T1)', async ({
  page,
}) => {
  await page.goto('/#/trip/new?regions=JPN');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2017');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  const url = page.url();
  await page.getByLabel('บันทึก', { exact: true }).fill('x');
  await page.getByRole('button', { name: 'เอาญี่ปุ่นออก' }).click();
  await page.waitForTimeout(800);
  await page.goto(url);
  await page.reload();
  await expect(page.getByRole('list', { name: 'พื้นที่' })).toContainText('ญี่ปุ่น');
});

test('changing the year keeps month and day; partial country opens its provinces (AC-T2, AC-T3)', async ({
  page,
}) => {
  await page.goto('/#/trip/new?regions=TH-50');
  const year = page.getByLabel('ปี (ค.ศ.)').first();
  await year.fill('2019');
  await page.getByLabel('เดือน').first().selectOption({ label: 'มีนาคม' });
  await page.getByLabel('วัน').first().selectOption('10');
  await year.fill('256');
  await year.fill('2020');
  await expect(page.getByLabel('เดือน').first()).toHaveValue('3');
  await expect(page.getByLabel('วัน').first()).toHaveValue('10');

  await page.getByRole('button', { name: 'กลับไปแผนที่โลก' }).click();
  const tha = page.locator('.map-pane path.region[data-id="THA"]');
  await expect(tha).toHaveAttribute('aria-label', /มีจังหวัดในทริป/);
  await tha.dispatchEvent('click', { detail: 1 });
  await expect(page.locator('.map-pane path.region')).toHaveCount(77);
  await expect(page.getByRole('list', { name: 'พื้นที่' })).not.toContainText('ไทย');
});

test('real double-click with a delay drills without adding the country', async ({ page }) => {
  await page.goto('/#/trip/new');
  const chn = page.locator('.map-pane path.region[data-id="CHN"]');
  await expect(chn).toBeVisible();
  const b = (await chn.boundingBox())!;
  const at = { x: b.x + b.width * 0.5, y: b.y + b.height * 0.5 };
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(150);
  // the second press of a double-click (detail 2)
  await page.mouse.move(at.x, at.y);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await expect(page.locator('.map-pane path.region')).toHaveCount(31);
  await expect(page.getByRole('list', { name: 'พื้นที่' }).getByRole('listitem')).toHaveCount(0);
});

test('reload right after typing keeps the edit; the same new-trip link opens a fresh page', async ({
  page,
}) => {
  await page.goto('/#/trip/new?regions=TH-50');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2023');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await page.getByLabel('ชื่อทริป').fill('เหนือ');
  await page.reload(); // well inside the 500 ms autosave delay
  await expect(page.getByLabel('ชื่อทริป')).toHaveValue('เหนือ');

  await page.goto('/#/map');
  await page.goto('/#/trip/new?regions=TH-50');
  await expect(page.getByLabel('ชื่อทริป')).toHaveValue('');
  await expect(page.getByLabel('ปี (ค.ศ.)').first()).toHaveValue('');
});

test('a tab switch mid-edit never brings back an older edit later', async ({ page }) => {
  await page.goto('/#/trip/new?regions=TH-50');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2023');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  const name = page.getByLabel('ชื่อทริป');
  await name.fill('A');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  });
  await name.fill('B');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await page.waitForTimeout(800); // the autosave of B has run
  const url = page.url();
  await page.goto('/#/map');
  await page.goto(url);
  await expect(name).toHaveValue('B');
});

test('the form stays still on a phone while an edit is saved', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/#/trip/new?regions=TH-50');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2019');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  const title = page.getByLabel('ชื่อทริป');
  const top = (await title.boundingBox())!.y;
  await title.fill('เหนือ');
  for (let i = 0; i < 12; i++) {
    expect((await title.boundingBox())!.y).toBe(top);
    await page.waitForTimeout(100);
  }
});
