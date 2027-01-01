// Test helper: stores synthetic trips and region states straight in IndexedDB.
type Page = import('@playwright/test').Page;

export interface SeedTrip {
  startDate: string;
  endDate?: string;
  regionIds: string[];
  companions?: string[];
  title?: string;
  note?: string;
  photos?: Array<{ w: number; h: number; caption?: string }>; // coloured prints, 1024px at most
}

/** Id of the n-th seeded trip (from 1). */
export const tripId = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;

export async function seedTrips(
  page: Page,
  trips: SeedTrip[],
  regions: Array<[string, string]> = [], // [regionId, status]
) {
  await page.evaluate(
    async ({ trips, regions }) => {
      const db: IDBDatabase = await new Promise((res, rej) => {
        const r = indexedDB.open('atlasscrap');
        r.onsuccess = () => res(r.result);
        r.onerror = rej;
      });
      const print = async (w: number, h: number, hue: number, edge: number) => {
        const k = edge / Math.max(w, h);
        const c = new OffscreenCanvas(w * k, h * k);
        const g = c.getContext('2d')!;
        g.fillStyle = `hsl(${hue} 70% 60%)`;
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width / 3, c.height / 3); // a corner, so cropping is visible
        return c.convertToBlob({ type: 'image/webp' });
      };
      const photos = await Promise.all(
        trips.flatMap((t, i) =>
          (t.photos ?? []).map(async (p, n) => ({
            id: `00000000-0000-4000-a000-${String(i * 1000 + n + 1).padStart(12, '0')}`,
            trip: i,
            n,
            p,
            thumb: await print(p.w, p.h, n * 47, 512),
            display: await print(p.w, p.h, n * 47, 1024),
          })),
        ),
      );
      const tx = db.transaction(['regions', 'trips', 'photos', 'photoBlobs'], 'readwrite');
      const now = Date.now();
      const parent = (id: string) =>
        ({ TH: 'THA', CN: 'CHN', JP: 'JPN' })[id.match(/^([A-Z]{2})-/)?.[1] ?? ''] ?? null;
      trips.forEach((t, i) =>
        tx.objectStore('trips').put({
          id: `00000000-0000-4000-9000-${String(i + 1).padStart(12, '0')}`,
          title: t.title ?? '',
          startDate: t.startDate,
          ...(t.endDate ? { endDate: t.endDate } : {}),
          year: Number(t.startDate.slice(0, 4)),
          regionIds: t.regionIds,
          companions: t.companions ?? [],
          note: t.note ?? '',
          createdAt: now + i,
          updatedAt: now + i,
        }),
      );
      for (const { id, trip, n, p, thumb, display } of photos) {
        tx.objectStore('photos').put({
          id,
          tripId: `00000000-0000-4000-9000-${String(trip + 1).padStart(12, '0')}`,
          caption: p.caption ?? '',
          width: p.w,
          height: p.h,
          mime: 'image/webp',
          bytes: thumb.size + display.size,
          sha256: (trip * 1000 + n).toString(16).padStart(64, '0'),
          order: n,
          createdAt: now,
          updatedAt: now,
        });
        tx.objectStore('photoBlobs').put({ photoId: id, variant: 'thumb', blob: thumb });
        tx.objectStore('photoBlobs').put({ photoId: id, variant: 'display', blob: display });
      }
      const marked = new Map(regions);
      for (const t of trips)
        for (const id of t.regionIds) if (!marked.has(id)) marked.set(id, 'visited');
      for (const [regionId, status] of marked)
        tx.objectStore('regions').put({
          regionId,
          parentId: parent(regionId),
          status,
          updatedAt: now,
        });
      await new Promise((res, rej) => {
        tx.oncomplete = res;
        tx.onerror = rej;
      });
      db.close();
    },
    { trips, regions },
  );
}
