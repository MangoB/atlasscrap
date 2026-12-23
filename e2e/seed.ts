// Test helper: stores synthetic trips and region states straight in IndexedDB.
type Page = import('@playwright/test').Page;

export interface SeedTrip {
  startDate: string;
  endDate?: string;
  regionIds: string[];
  companions?: string[];
  title?: string;
}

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
      const tx = db.transaction(['regions', 'trips'], 'readwrite');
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
          note: '',
          createdAt: now + i,
          updatedAt: now + i,
        }),
      );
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
