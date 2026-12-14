// Test helper: stores generated photos and masks straight in IndexedDB (synthetic data only).
type Page = import('@playwright/test').Page;

/** One photo per region (a coloured 512x384 WebP thumb and display), each shown in its region. */
export async function seedMasks(page: Page, regionIds: string[], status = 'visited') {
  await page.evaluate(
    async ({ regionIds, status }) => {
      const uuid = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
      const img = async (i: number) => {
        const c = new OffscreenCanvas(512, 384);
        const g = c.getContext('2d')!;
        g.fillStyle = `hsl(${(i * 47) % 360} 70% 55%)`;
        g.fillRect(0, 0, 512, 384);
        g.fillStyle = '#fff';
        g.fillRect(0, 0, 256, 192); // a corner, so the position is visible
        return c.convertToBlob({ type: 'image/webp' });
      };
      const blobs = await Promise.all(regionIds.map((_, i) => img(i)));
      const db: IDBDatabase = await new Promise((res, rej) => {
        const r = indexedDB.open('atlasscrap');
        r.onsuccess = () => res(r.result);
        r.onerror = rej;
      });
      const tx = db.transaction(['regions', 'photos', 'photoBlobs'], 'readwrite');
      const now = Date.now();
      regionIds.forEach((regionId, i) => {
        const id = uuid(i);
        tx.objectStore('photos').put({
          id,
          caption: '',
          width: 2048,
          height: 1536,
          mime: 'image/webp',
          bytes: blobs[i].size * 2,
          sha256: i.toString(16).padStart(64, '0'),
          order: 0,
          createdAt: now,
          updatedAt: now,
        });
        for (const variant of ['thumb', 'display'])
          tx.objectStore('photoBlobs').put({ photoId: id, variant, blob: blobs[i] });
        tx.objectStore('regions').put({
          regionId,
          parentId: /^[A-Z]{2}-/.test(regionId)
            ? regionId.startsWith('TH-')
              ? 'THA'
              : 'CHN'
            : null,
          status,
          mask: { photoId: id, offsetX: 0, offsetY: 0, scale: 1 },
          updatedAt: now,
        });
      });
      await new Promise((res, rej) => {
        tx.oncomplete = res;
        tx.onerror = rej;
      });
      db.close();
    },
    { regionIds, status },
  );
}
