import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type AtlasDb, type Photo, type Trip } from '../src/lib/db/schema';
import {
  companionNames,
  deletePhoto,
  deleteTrip,
  getEra,
  saveTrip,
  setEra,
  setRegionStatus,
  undoAutoStatus,
  type TripInput,
} from '../src/lib/db/services';

let db: AtlasDb;
let n = 0;
beforeEach(() => {
  db = openDb(`test-${++n}`);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(1_000);
});
afterEach(async () => {
  vi.useRealTimers();
  await db.delete();
});
const tick = () => vi.setSystemTime(Date.now() + 1000);

const trip = (id: string, regionIds: string[], extra: Partial<TripInput> = {}): TripInput => ({
  id,
  title: '',
  startDate: '2019-05',
  regionIds,
  companions: [],
  note: '',
  ...extra,
});
const photo = (id: string, tripId: string, order: number): Photo => ({
  id,
  tripId,
  caption: '',
  width: 10,
  height: 10,
  mime: 'image/webp',
  bytes: 1,
  sha256: 'a'.repeat(64),
  order,
  createdAt: 1,
  updatedAt: 1,
});
const status = async (id: string) => {
  const row = await db.regions.get(id);
  return row && 'status' in row ? row.status : undefined;
};

describe('region status (AC-S1, AC-S3)', () => {
  it('sets parentId and keeps other fields', async () => {
    await db.regions.put({
      regionId: 'TH-50',
      parentId: 'THA',
      status: 'want',
      color: '#ff0000',
      updatedAt: 1,
    });
    tick();
    await setRegionStatus('TH-50', 'none', db);
    expect(await db.regions.get('TH-50')).toEqual({
      regionId: 'TH-50',
      parentId: 'THA',
      status: 'none',
      color: '#ff0000',
      updatedAt: 2_000,
    });
  });
});

describe('saveTrip auto status (AC-S4, AC-S5)', () => {
  it('new regions none/want become visited; lived stays', async () => {
    await setRegionStatus('TH-57', 'want', db);
    await setRegionStatus('TH-10', 'lived', db);
    tick();
    const changes = await saveTrip(trip('t1', ['TH-50', 'TH-57', 'TH-10', 'TH-50']), db);
    expect(changes.map((c) => [c.regionId, c.before])).toEqual([
      ['TH-50', 'none'],
      ['TH-57', 'want'],
    ]);
    expect(await status('TH-50')).toBe('visited');
    expect(await status('TH-10')).toBe('lived');
    const saved = (await db.trips.get('t1')) as Trip;
    expect(saved.regionIds).toEqual(['TH-50', 'TH-57', 'TH-10']);
    expect(saved.year).toBe(2019);
    expect(await db.regions.get('TH-50')).toMatchObject({ parentId: 'THA' });
  });

  it('only newly added regions change; edits keep createdAt', async () => {
    await saveTrip(trip('t1', ['TH-50']), db);
    tick();
    await setRegionStatus('TH-50', 'none', db); // user clears it afterwards
    tick();
    const changes = await saveTrip(trip('t1', ['TH-50', 'CN-GD']), db);
    expect(changes.map((c) => c.regionId)).toEqual(['CN-GD']);
    expect(await status('TH-50')).toBe('none');
    expect(await db.trips.get('t1')).toMatchObject({ createdAt: 1_000, updatedAt: 3_000 });
  });

  it('removing a region or deleting the trip keeps statuses', async () => {
    await saveTrip(trip('t1', ['TH-50', 'JPN']), db);
    await saveTrip(trip('t1', ['JPN']), db);
    expect(await status('TH-50')).toBe('visited');
    await deleteTrip('t1', db);
    expect(await status('JPN')).toBe('visited');
  });

  it('undo reverts only the auto change, as a newer write', async () => {
    await setRegionStatus('TH-57', 'want', db);
    tick();
    const changes = await saveTrip(trip('t1', ['TH-50', 'TH-57', 'TH-10']), db);
    tick();
    await setRegionStatus('TH-10', 'lived', db); // changed by the user since: undo must not touch it
    tick();
    await undoAutoStatus(changes, db);
    expect(await status('TH-50')).toBe('none');
    expect(await status('TH-57')).toBe('want');
    expect(await status('TH-10')).toBe('lived');
    expect((await db.regions.get('TH-57'))?.updatedAt).toBe(4_000);
  });

  it('normalizes companions and rejects a bad start date', async () => {
    await saveTrip(trip('t1', ['JPN'], { companions: [' Mai', 'mai', 'Ploy'] }), db);
    expect(((await db.trips.get('t1')) as Trip).companions).toEqual(['Mai', 'Ploy']);
    await expect(saveTrip(trip('t2', ['JPN'], { startDate: '2019-13' }), db)).rejects.toThrow();
  });
});

describe('deletes (tombstones)', () => {
  it('deleteTrip tombstones trip and photos, removes blobs, hides companions', async () => {
    await saveTrip(trip('t1', ['JPN'], { companions: ['Old'] }), db);
    await saveTrip(trip('t2', ['JPN'], { companions: ['Mai'] }), db);
    await db.photos.bulkPut([photo('p1', 't1', 0), photo('p2', 't1', 1), photo('p3', 't2', 0)]);
    for (const id of ['p1', 'p2', 'p3'])
      await db.photoBlobs.bulkPut([
        { photoId: id, variant: 'display', blob: new Blob(['d']) },
        { photoId: id, variant: 'thumb', blob: new Blob(['t']) },
      ]);
    tick();
    await deleteTrip('t1', db);
    expect(await db.trips.get('t1')).toEqual({ id: 't1', updatedAt: 2_000, deleted: true });
    expect(await db.photos.get('p1')).toEqual({ id: 'p1', updatedAt: 2_000, deleted: true });
    expect(await db.photoBlobs.count()).toBe(2);
    expect(await companionNames(db)).toEqual(['Mai']);
    expect(await db.photos.where('tripId').equals('t1').count()).toBe(0);
  });

  it('deletePhoto clears the cover so the first photo shows', async () => {
    await saveTrip(trip('t1', ['JPN'], { coverPhotoId: 'p2' }), db);
    await db.photos.bulkPut([photo('p1', 't1', 0), photo('p2', 't1', 1)]);
    await db.photoBlobs.put({ photoId: 'p2', variant: 'thumb', blob: new Blob(['t']) });
    tick();
    await deletePhoto('p2', db);
    const t = (await db.trips.get('t1')) as Trip;
    expect(t.coverPhotoId).toBeUndefined();
    expect(t.updatedAt).toBe(2_000);
    expect(await db.photos.get('p2')).toEqual({ id: 'p2', updatedAt: 2_000, deleted: true });
    expect(await db.photoBlobs.count()).toBe(0);
    await deletePhoto('p1', db); // not the cover: trip untouched
    expect(((await db.trips.get('t1')) as Trip).updatedAt).toBe(2_000);
  });
});

describe('settings', () => {
  it('era defaults to BE and is stored on this device', async () => {
    expect(await getEra(db)).toBe('be');
    await setEra('ce', db);
    expect(await getEra(db)).toBe('ce');
  });
});
