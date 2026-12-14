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
  await expect(display.getByRole('button', { name: 'ทั้งคู่' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await display.getByRole('button', { name: 'สี' }).click();
  await expect(images).toHaveCount(0);
  await page.reload();
  await expect(page.locator('path.region')).toHaveCount(77);
  await expect(images).toHaveCount(0); // kept on this device
  await page
    .getByRole('group', { name: 'การแสดงผลแผนที่' })
    .getByRole('button', { name: 'ทั้งคู่' })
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
    .getByRole('button', { name: 'รูป' })
    .click();
  await expect(page.locator('path.region[data-id="KOR"]')).toHaveClass(/none/);
  await expect(page.locator('path.region[data-id="KOR"]')).toHaveAttribute('aria-label', /เคยไป/);
});
