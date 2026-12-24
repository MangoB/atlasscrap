import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { seedMasks } from './masks';

test('photos fill their shapes on the map, inset included; display modes (AC-K11, K12, K14)', async ({
  page,
}) => {
  await page.goto('/#/map/THA');
  await expect(page.locator('path.region')).toHaveCount(77);
  const ids = await page.locator('path.region').evaluateAll((ps) => ps.map((p) => p.dataset.id!));
  await seedMasks(page, ids);
  await page.reload();
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  const images = page.locator('.masks image');
  await expect(images).toHaveCount(77 + 6); // the Bangkok inset has its own copies
  for (const img of (await images.all()).slice(0, 5))
    await expect(img).toHaveAttribute('href', /^blob:/);
  // clip ids are unique
  const clipIds = await page.locator('clipPath').evaluateAll((c) => c.map((e) => e.id));
  expect(new Set(clipIds).size).toBe(clipIds.length);

  const display = page.getByRole('group', { name: 'การแสดงผลแผนที่' });
  await expect(display.getByRole('button', { name: 'รูป+สี' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await display.getByRole('button', { name: 'สี', exact: true }).click();
  await expect(images).toHaveCount(0);
  // the choice is written in the background: reload only once it is stored
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<unknown>((res) => {
            const r = indexedDB.open('atlasscrap');
            r.onsuccess = () => {
              const g = r.result.transaction('settings').objectStore('settings').get('mapDisplay');
              g.onsuccess = () => {
                res(g.result?.value);
                r.result.close();
              };
            };
          }),
      ),
    )
    .toBe('color');
  await page.reload();
  await expect(page.locator('path.region')).toHaveCount(77);
  await expect(images).toHaveCount(0); // kept on this device
  await page
    .getByRole('group', { name: 'การแสดงผลแผนที่' })
    .getByRole('button', { name: 'รูป+สี' })
    .click();
  await expect(images).toHaveCount(83);

  // hover over a photo draws an outline above it; the label says it has a photo
  const cm = page.locator('path.region[data-id="TH-50"]');
  await expect(cm).toHaveAttribute('aria-label', /มีรูป/);
  await cm.hover({ force: true });
  await expect(page.locator('path.ring')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/masks-tha.png' });

  // zoomed in: the few photos shown much larger than the thumb switch to the display image
  await expect(page.locator('image[data-variant="display"]')).toHaveCount(0);
  const box = (await page.locator('svg[role="group"]').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.3);
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, -300);
  await expect(page.locator('image[data-variant="display"]').first()).toBeAttached();
  expect(await page.locator('image[data-variant="display"]').count()).toBeLessThanOrEqual(12);
  await page.getByRole('button', { name: 'รีเซ็ตมุมมอง' }).click();
  await expect(page.locator('image[data-variant="display"]')).toHaveCount(0);
});

test('photos mode greys places without a photo; world shows only country photos', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await seedMasks(page, ['JPN', 'TH-50'], 'visited');
  await page.evaluate(async () => {
    // a visited country without a photo
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open('atlasscrap');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('regions', 'readwrite');
    tx.objectStore('regions').put({
      regionId: 'KOR',
      parentId: null,
      status: 'visited',
      updatedAt: Date.now(),
    });
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
  });
  await page.reload();
  await expect(page.locator('.masks image')).toHaveCount(1); // JPN only, not the province
  await page
    .getByRole('group', { name: 'การแสดงผลแผนที่' })
    .getByRole('button', { name: 'รูป', exact: true })
    .click();
  await expect(page.locator('path.region[data-id="KOR"]')).toHaveClass(/none/);
  await expect(page.locator('path.region[data-id="KOR"]')).toHaveAttribute('aria-label', /เคยไป/);
});

const FIX = 'tests/fixtures/';
type Page = import('@playwright/test').Page;
type AxePage = ConstructorParameters<typeof AxeBuilder>[0]['page'];
const serious = async (page: Page) =>
  (
    await new AxeBuilder({ page: page as unknown as AxePage }).include('dialog[open]').analyze()
  ).violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''));
const maskOf = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      new Promise<unknown>((res) => {
        const r = indexedDB.open('atlasscrap');
        r.onsuccess = () => {
          const g = r.result.transaction('regions').objectStore('regions').get(id);
          g.onsuccess = () => {
            res(g.result?.mask);
            r.result.close();
          };
        };
      }),
    id,
  );

test('choose a trip photo, position it, adjust, cancel, remove with undo (AC-K1, K2, K4–K8)', async ({
  page,
}) => {
  await page.goto('/#/trip/new?regions=TH-50');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2019');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles([FIX + 'gps-rotated.jpg']);
  await expect(page.locator('.grid > li')).toHaveCount(1, { timeout: 30_000 });

  await page.goto('/#/map/THA?r=TH-50');
  const panel = page.getByRole('complementary');
  await panel.getByRole('button', { name: 'เลือกรูป' }).click();
  const dlg = page.getByRole('dialog', { name: 'เลือกรูปให้ เชียงใหม่' });
  await expect(dlg).toBeVisible();
  expect(await serious(page)).toEqual([]); // AC-K18
  await dlg.getByRole('button', { name: /รูปที่ 1 จาก .* · รูปปก/ }).click(); // the trip's cover
  const stage = page.getByRole('application', { name: 'พื้นที่จัดตำแหน่งรูป' });
  await expect(stage).toBeFocused(); // the pressed photo is gone: focus starts on the stage
  expect(await serious(page)).toEqual([]);
  // drag moves the photo; the slider zooms
  const b = (await stage.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2 + 60, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('slider', { name: 'ซูม' }).fill('200');
  await page.getByRole('slider', { name: 'หมุนรูป' }).fill('30');
  await page.getByRole('button', { name: 'หมุนขวา 90°' }).click();
  await stage.focus();
  await page.keyboard.press(']');
  await expect(page.getByRole('slider', { name: 'หมุนรูป' })).toHaveValue('125');
  await page.screenshot({ path: 'test-results/mask-editor.png' });
  await expect(page.getByRole('slider', { name: 'ซูม' })).toHaveAttribute('aria-valuetext', '200%');
  await page.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('.toast').filter({ hasText: 'บันทึกรูปของ เชียงใหม่ แล้ว' })).toBeVisible();
  const saved = (await maskOf(page, 'TH-50')) as {
    scale: number;
    offsetX: number;
    offsetY: number;
    rotation: number;
  };
  expect(saved.rotation).toBe(125);
  await expect(page.locator('.masks image')).toHaveAttribute('transform', /^rotate\(125 /);
  expect(saved.scale).toBeCloseTo(2);
  expect(saved.offsetX !== 0 || saved.offsetY !== 0).toBe(true);
  await expect(page.locator('.masks image')).toHaveCount(1);
  await expect(panel.getByRole('img', { name: 'รูปของ เชียงใหม่ บนแผนที่' })).toBeVisible();
  await page.screenshot({ path: 'test-results/mask-panel.png' });

  // adjust with the keyboard, then cancel: nothing changes
  await panel.getByRole('button', { name: 'ปรับตำแหน่ง' }).click();
  await expect(stage).toBeVisible();
  await stage.focus();
  await page.keyboard.press('0');
  await expect(page.getByRole('slider', { name: 'ซูม' })).toHaveAttribute('aria-valuetext', '100%');
  await expect(page.getByRole('slider', { name: 'หมุนรูป' })).toHaveValue('0');
  await page.keyboard.press('+');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Escape'); // cancels the dialog only
  await expect(stage).toBeHidden();
  await expect(page).toHaveURL(/r=TH-50/);
  await expect(panel.getByRole('button', { name: 'ปรับตำแหน่ง' })).toBeFocused();
  expect(await maskOf(page, 'TH-50')).toEqual(saved);

  // remove a trip photo: at once, with undo
  await panel.getByRole('button', { name: 'เอารูปออก' }).click();
  await expect(page.locator('.masks image')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'เลือกรูป' })).toBeFocused();
  await page
    .locator('.toast')
    .filter({ hasText: 'เอารูปออกจาก เชียงใหม่ แล้ว' })
    .getByRole('button', { name: 'เลิกทำ' })
    .click();
  await expect(page.locator('.masks image')).toHaveCount(1);
  expect(await maskOf(page, 'TH-50')).toEqual(saved);

  // deleting the trip warns that the photo leaves the map
  await page.goto('/#/map/THA?r=TH-50');
  await panel
    .getByRole('link', { name: /เชียงใหม่/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'ลบทริป' }).click();
  await expect(page.getByRole('dialog')).toContainText('รูปบนแผนที่ 1 รูปจะถูกเอาออกด้วย');
});

test('a photo uploaded for a place only, shown only while visited, removed after asking (AC-K3, K8)', async ({
  page,
}) => {
  await page.goto('/#/map/THA?r=TH-10');
  const panel = page.getByRole('complementary');
  // photos only for places visited or lived in
  await expect(panel).toContainText('ใส่รูปบนแผนที่ได้เมื่อสถานะเป็น เคยไป หรือ เคยอยู่');
  await expect(panel.getByRole('button', { name: 'เลือกรูป' })).toHaveCount(0);
  await panel.getByLabel('เคยอยู่').check();
  await panel.getByRole('button', { name: 'เลือกรูป' }).click();
  const dlg = page.getByRole('dialog', { name: /เลือกรูปให้/ });
  await expect(dlg).toContainText('ทริปของที่นี่ยังไม่มีรูป');
  await dlg.locator('input[type=file]').setInputFiles(FIX + 'plain.png');
  const stage = page.getByRole('application', { name: 'พื้นที่จัดตำแหน่งรูป' });
  await expect(stage).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(page.locator('.masks image')).toHaveCount(2); // Bangkok is also in the inset
  await expect(page.locator('path.region[data-id="TH-10"]')).toHaveClass(/lived/); // status unchanged

  // a lower status hides the photo but keeps it; back up, it shows again
  await panel.getByLabel('อยากไป').check();
  await expect(page.locator('.masks image')).toHaveCount(0);
  await expect(panel).toContainText('รูปถูกซ่อนไว้');
  await panel.getByLabel('เคยไป').check();
  await expect(page.locator('.masks image')).toHaveCount(2);

  await panel.getByRole('button', { name: 'เอารูปออก' }).click();
  const ask = page.getByRole('dialog', { name: 'ลบรูปนี้?' });
  await expect(ask.getByRole('button', { name: 'ยกเลิก' })).toBeFocused();
  await ask.getByRole('button', { name: 'ลบรูป' }).click();
  await expect(page.locator('.masks image')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'เลือกรูป' })).toBeFocused();
  const livePhotos = await page.evaluate(
    () =>
      new Promise<number>((res) => {
        const r = indexedDB.open('atlasscrap');
        r.onsuccess = () => {
          const g = r.result.transaction('photos').objectStore('photos').getAll();
          g.onsuccess = () => res(g.result.filter((p: { deleted?: true }) => !p.deleted).length);
        };
      }),
  );
  expect(livePhotos).toBe(0);
});

test('cancelling after an upload leaves no photo behind (AC-K7)', async ({ page }) => {
  await page.goto('/#/map?r=JPN');
  await page.getByRole('complementary').getByLabel('เคยไป').check();
  await page.getByRole('complementary').getByRole('button', { name: 'เลือกรูป' }).click();
  await page.locator('dialog input[type=file]').setInputFiles(FIX + 'plain.png');
  await expect(page.getByRole('application')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'ยกเลิก' }).click();
  await expect(page.getByRole('application')).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((res) => {
            const r = indexedDB.open('atlasscrap');
            r.onsuccess = () => {
              const g = r.result.transaction('photoBlobs').objectStore('photoBlobs').count();
              g.onsuccess = () => res(g.result);
            };
          }),
      ),
    )
    .toBe(0);
});

test('a photo that is gone shows the colour; photos mode never strands the map (AC-K10, AC-K11)', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await seedMasks(page, ['JPN', 'FRA'], 'visited');
  await page.evaluate(async () => {
    // FRA's photo is deleted (a tombstone), its mask stays
    const db: IDBDatabase = await new Promise((res) => {
      const r = indexedDB.open('atlasscrap');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction(['photos', 'photoBlobs'], 'readwrite');
    const id = '00000000-0000-4000-8000-000000000002';
    tx.objectStore('photos').put({ id, deleted: true, updatedAt: Date.now() });
    tx.objectStore('photoBlobs').delete([id, 'thumb']);
    tx.objectStore('photoBlobs').delete([id, 'display']);
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
  });
  await page.goto('/#/map?r=FRA');
  await page.reload();
  await expect(page.locator('.masks image')).toHaveCount(1); // JPN only
  await expect(page.locator('path.region[data-id="FRA"]')).toHaveClass(/visited/);
  const panel = page.getByRole('complementary');
  await expect(panel).toContainText('ไม่พบรูปนี้แล้ว');
  await expect(panel.getByRole('button', { name: 'เลือกรูปใหม่' })).toBeVisible();

  // photos mode, then the last photo leaves: the map shows its colours again
  await page
    .getByRole('group', { name: 'การแสดงผลแผนที่' })
    .getByRole('button', { name: 'รูป', exact: true })
    .click();
  await expect(page.locator('path.region[data-id="FRA"]')).toHaveClass(/none/);
  await panel.getByRole('button', { name: 'เอารูปออก' }).click(); // FRA's dangling mask
  await page.goto('/#/map?r=JPN');
  await panel.getByRole('button', { name: 'เอารูปออก' }).click();
  await page.getByRole('dialog', { name: 'ลบรูปนี้?' }).getByRole('button', { name: 'ลบรูป' }).click();
  await expect(page.locator('.masks image')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'การแสดงผลแผนที่' })).toBeHidden();
  await expect(page.locator('path.region[data-id="FRA"]')).toHaveClass(/visited/);
});

test('on a phone held sideways the photo stays visible in the editor', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'เริ่มเลย' }).click();
  await seedMasks(page, ['TH-50'], 'visited');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto('/#/map/THA?r=TH-50');
  await page.reload();
  await page.getByRole('button', { name: 'ปรับตำแหน่ง' }).click();
  const stage = page.locator('dialog .stage');
  await expect(stage).toBeVisible();
  expect((await stage.boundingBox())!.height).toBeGreaterThanOrEqual(200);
});

test('a collage: add photos, choose a layout, move one, take one out, remove with undo', async ({
  page,
}) => {
  await page.goto('/#/trip/new?regions=TH-50');
  await page.getByLabel('ปี (ค.ศ.)').first().fill('2019');
  await expect(page.getByText('บันทึกแล้ว')).toBeVisible();
  await page
    .locator('input[type=file]')
    .setInputFiles([FIX + 'gps-rotated.jpg', FIX + 'plain.png']);
  await expect(page.locator('.grid > li')).toHaveCount(2, { timeout: 30_000 });
  await page.goto('/#/map/THA?r=TH-50');
  const panel = page.getByRole('complementary');
  await panel.getByRole('button', { name: 'เลือกรูป' }).click();
  const dlg = page.locator('dialog.mask-dialog');
  await dlg.getByRole('button', { name: /รูปที่ 1 จาก/ }).click();
  await dlg.getByRole('button', { name: 'เพิ่มรูป' }).click();
  await dlg.getByRole('button', { name: /รูปที่ 2 จาก/ }).click();
  await dlg.getByRole('button', { name: 'เพิ่มรูป' }).click();
  await dlg.locator('input[type=file]').setInputFiles(FIX + 'plain.png'); // the same file: reused
  const pics = dlg.getByRole('list', { name: 'รูปในพื้นที่นี้' }).getByRole('button');
  await expect(pics).toHaveCount(3, { timeout: 30_000 });
  await expect(pics.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await dlg.getByRole('button', { name: 'แบ่งบนล่าง' }).click();
  expect(await serious(page)).toEqual([]);

  // only the active photo moves; a click on another piece makes that one active
  await dlg.getByRole('slider', { name: 'ซูม' }).fill('300');
  await dlg.getByRole('slider', { name: 'หมุนรูป' }).fill('20');
  await pics.nth(0).click();
  await expect(dlg.getByRole('slider', { name: 'ซูม' })).toHaveValue('100');
  await pics.nth(2).click(); // zoomed: its faded overlay now lies over the other pieces
  const middle = (await dlg
    .locator('.stage g[clip-path]')
    .nth(0)
    .evaluate((el) => {
      const g = el as SVGGElement;
      const p = g.ownerSVGElement!.querySelector(
        `${g.getAttribute('clip-path')!.slice(4, -1)} path`,
      )!;
      const b = (p as SVGPathElement).getBBox();
      const m = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2);
      const s = m.matrixTransform(g.getScreenCTM()!);
      return [s.x, s.y];
    })) as [number, number];
  await page.mouse.click(...middle);
  await expect(pics.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({ path: 'test-results/collage-editor.png' });
  await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('.masks image')).toHaveCount(3);
  const saved = (await maskOf(page, 'TH-50')) as {
    scale: number;
    collage: { layout: string; more: { scale: number; rotation?: number }[] };
  };
  expect(saved.scale).toBe(1);
  expect(saved.collage.layout).toBe('rows');
  expect(saved.collage.more.map((m) => m.rotation)).toEqual([undefined, 20]);
  expect(saved.collage.more[1].scale).toBeCloseTo(3);

  // a photo deleted in another tab leaves the editor; the others stay as they are
  await panel.getByRole('button', { name: 'ปรับตำแหน่ง' }).click();
  await expect(pics).toHaveCount(3);
  await page.evaluate(
    (id) =>
      new Promise((res) => {
        const r = indexedDB.open('atlasscrap');
        r.onsuccess = () => {
          const tx = r.result.transaction('photos', 'readwrite');
          const store = tx.objectStore('photos');
          store.get(id).onsuccess = (e) => {
            const row = (e.target as IDBRequest).result;
            store.put({ id, updatedAt: Date.now(), deleted: true });
            tx.oncomplete = () => {
              r.result.close();
              (window as unknown as { row: unknown }).row = row;
              res(null);
            };
          };
        };
      }),
    (saved as unknown as { photoId: string }).photoId,
  );
  await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(dlg.getByRole('alert')).toContainText('มีรูปถูกลบไปแล้ว');
  await expect(pics).toHaveCount(2);
  await dlg.getByRole('button', { name: 'ยกเลิก' }).click();
  await page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('atlasscrap');
        r.onsuccess = () => {
          const tx = r.result.transaction('photos', 'readwrite');
          tx.objectStore('photos').put((window as unknown as { row: unknown }).row);
          tx.oncomplete = () => res(r.result.close());
        };
      }),
  );

  // take the first one out, then remove all with undo
  await panel.getByRole('button', { name: 'ปรับตำแหน่ง' }).click();
  await dlg.getByRole('button', { name: 'เอารูปที่ 1 ออก' }).click();
  await expect(pics).toHaveCount(2);
  await dlg.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(page.locator('.masks image')).toHaveCount(2);
  const two = await maskOf(page, 'TH-50');
  await panel.getByRole('button', { name: 'เอารูปออก' }).click();
  await expect(page.locator('.masks image')).toHaveCount(0);
  await page
    .locator('.toast')
    .filter({ hasText: 'เอารูปออกจาก' })
    .getByRole('button', { name: 'เลิกทำ' })
    .click();
  await expect(page.locator('.masks image')).toHaveCount(2);
  expect(await maskOf(page, 'TH-50')).toEqual(two);
});
