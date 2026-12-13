import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openDb, type AtlasDb } from '../src/lib/db/schema';
import { acquire, cachedUrls, release } from '../src/lib/photos/urlCache';

let db: AtlasDb;
let n = 0;
const created: string[] = [];
const revoked: string[] = [];
beforeEach(async () => {
  db = openDb(`url-${++n}`);
  await db.photoBlobs.put({ photoId: 'p1', variant: 'thumb', blob: new Blob(['t']) });
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    created.push(`blob:${created.length}`);
    return created.at(-1)!;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => void revoked.push(u));
});
afterEach(async () => {
  vi.restoreAllMocks();
  created.length = revoked.length = 0;
  await db.delete();
});

it('shares one URL between users and revokes it after the last release', async () => {
  const [a, b] = await Promise.all([acquire('p1', 'thumb', db), acquire('p1', 'thumb', db)]);
  expect(a).toBe(b);
  expect(created).toHaveLength(1);
  release('p1', 'thumb');
  expect(revoked).toEqual([]);
  release('p1', 'thumb');
  expect(revoked).toEqual([]); // revoked on the next task, not at once
  await new Promise((r) => setTimeout(r));
  expect(revoked).toEqual([a]);
  expect(cachedUrls()).toBe(0);
  release('p1', 'thumb'); // extra release is harmless
});

it('a release followed at once by an acquire keeps the same URL (re-render)', async () => {
  const a = await acquire('p1', 'thumb', db);
  release('p1', 'thumb');
  expect(await acquire('p1', 'thumb', db)).toBe(a);
  await new Promise((r) => setTimeout(r));
  expect(revoked).toEqual([]);
  expect(created).toHaveLength(1);
  release('p1', 'thumb');
});

it('returns null for a missing blob', async () => {
  expect(await acquire('nope', 'display', db)).toBeNull();
  expect(created).toEqual([]);
});
