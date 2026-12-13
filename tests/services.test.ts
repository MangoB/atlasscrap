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

// valid UUIDs that still read as t1, p1… in failures
const U = (name: string) =>
  `00000000-0000-4000-8000-${Buffer.from(name).toString('hex').padStart(12, '0')}`;

const T0 = Date.UTC(2026, 11, 13); // 'today' for the no-future-trips rule
let db: AtlasDb;
let n = 0;
beforeEach(() => {
  db = openDb(`test-${++n}`);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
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
      updatedAt: T0 + 1000,
    });
  });
});

describe('saveTrip auto status (AC-S4, AC-S5)', () => {
  it('new regions none/want become visited; lived stays', async () => {
    await setRegionStatus('TH-57', 'want', db);
    await setRegionStatus('TH-10', 'lived', db);
    tick();
    const changes = await saveTrip(trip(U('t1'), ['TH-50', 'TH-57', 'TH-10', 'TH-50']), db);
    expect(changes.map((c) => [c.regionId, c.before])).toEqual([
      ['TH-50', 'none'],
      ['TH-57', 'want'],
    ]);
    expect(await status('TH-50')).toBe('visited');
    expect(await status('TH-10')).toBe('lived');
    const saved = (await db.trips.get(U('t1'))) as Trip;
    expect(saved.regionIds).toEqual(['TH-50', 'TH-57', 'TH-10']);
    expect(saved.year).toBe(2019);
    expect(await db.regions.get('TH-50')).toMatchObject({ parentId: 'THA' });
  });

  it('only newly added regions change; edits keep createdAt', async () => {
    await saveTrip(trip(U('t1'), ['TH-50']), db);
    tick();
    await setRegionStatus('TH-50', 'none', db); // user clears it afterwards
    tick();
    const changes = await saveTrip(trip(U('t1'), ['TH-50', 'CN-GD']), db);
    expect(changes.map((c) => c.regionId)).toEqual(['CN-GD']);
    expect(await status('TH-50')).toBe('none');
    expect(await db.trips.get(U('t1'))).toMatchObject({ createdAt: T0, updatedAt: T0 + 2000 });
  });

  it('removing a region or deleting the trip keeps statuses', async () => {
    await saveTrip(trip(U('t1'), ['TH-50', 'JPN']), db);
    await saveTrip(trip(U('t1'), ['JPN']), db);
    expect(await status('TH-50')).toBe('visited');
    await deleteTrip(U('t1'), db);
    expect(await status('JPN')).toBe('visited');
  });

  it('undo reverts only the auto change, as a newer write', async () => {
    await setRegionStatus('TH-57', 'want', db);
    tick();
    const changes = await saveTrip(trip(U('t1'), ['TH-50', 'TH-57', 'TH-10']), db);
    tick();
    await setRegionStatus('TH-10', 'lived', db); // changed by the user since: undo must not touch it
    tick();
    await undoAutoStatus(changes, db);
    expect(await status('TH-50')).toBe('none');
    expect(await status('TH-57')).toBe('want');
    expect(await status('TH-10')).toBe('lived');
    expect((await db.regions.get('TH-57'))?.updatedAt).toBe(T0 + 3000);
  });

  it('normalizes companions and rejects a bad start date', async () => {
    await saveTrip(trip(U('t1'), ['JPN'], { companions: [' Mai', 'mai', 'Ploy'] }), db);
    expect(((await db.trips.get(U('t1'))) as Trip).companions).toEqual(['Mai', 'Ploy']);
    await expect(saveTrip(trip(U('t2'), ['JPN'], { startDate: '2019-13' }), db)).rejects.toThrow();
    // nothing a backup import would reject is ever stored
    for (const bad of [
      { endDate: 'nope' },
      { startDate: '0999' },
      { startDate: '2099-01-01' },
      { endDate: '2019-04' },
      { title: 'x'.repeat(201) },
      { note: 'x'.repeat(20_001) },
      { regionIds: ['<svg>'] },
      { regionIds: Array.from({ length: 501 }, (_, i) => `TH-${i}`) },
    ])
      await expect(
        saveTrip(trip(U('t3'), ['JPN'], bad), db),
        JSON.stringify(bad).slice(0, 40),
      ).rejects.toThrow();
    await expect(saveTrip(trip('abc', ['JPN']), db)).rejects.toThrow();
    await saveTrip({ ...trip(U('t3'), ['JPN']), extra: 1 } as TripInput, db);
    expect(await db.trips.get(U('t3'))).not.toHaveProperty('extra');
    expect(await db.trips.get(U('t3'))).not.toHaveProperty('endDate');
  });
});

describe('deletes (tombstones)', () => {
  it('deleteTrip tombstones trip and photos, removes blobs, hides companions', async () => {
    await saveTrip(trip(U('t1'), ['JPN'], { companions: ['Old'] }), db);
    await saveTrip(trip(U('t2'), ['JPN'], { companions: ['Mai'] }), db);
    await db.photos.bulkPut([
      photo(U('p1'), U('t1'), 0),
      photo(U('p2'), U('t1'), 1),
      photo(U('p3'), U('t2'), 0),
    ]);
    for (const id of [U('p1'), U('p2'), U('p3')])
      await db.photoBlobs.bulkPut([
        { photoId: id, variant: 'display', blob: new Blob(['d']) },
        { photoId: id, variant: 'thumb', blob: new Blob(['t']) },
      ]);
    tick();
    await deleteTrip(U('t1'), db);
    expect(await db.trips.get(U('t1'))).toEqual({
      id: U('t1'),
      updatedAt: T0 + 1000,
      deleted: true,
    });
    expect(await db.photos.get(U('p1'))).toEqual({
      id: U('p1'),
      updatedAt: T0 + 1000,
      deleted: true,
    });
    expect(await db.photoBlobs.count()).toBe(2);
    expect(await companionNames(db)).toEqual(['Mai']);
    expect(await db.photos.where('tripId').equals(U('t1')).count()).toBe(0);
  });

  it('deletePhoto clears the cover so the first photo shows', async () => {
    await saveTrip(trip(U('t1'), ['JPN'], { coverPhotoId: U('p2') }), db);
    await db.photos.bulkPut([photo(U('p1'), U('t1'), 0), photo(U('p2'), U('t1'), 1)]);
    await db.photoBlobs.put({ photoId: U('p2'), variant: 'thumb', blob: new Blob(['t']) });
    tick();
    await deletePhoto(U('p2'), db);
    const t = (await db.trips.get(U('t1'))) as Trip;
    expect(t.coverPhotoId).toBeUndefined();
    expect(t.updatedAt).toBe(T0 + 1000);
    expect(await db.photos.get(U('p2'))).toEqual({
      id: U('p2'),
      updatedAt: T0 + 1000,
      deleted: true,
    });
    expect(await db.photoBlobs.count()).toBe(0);
    await deletePhoto(U('p1'), db); // not the cover: trip untouched
    expect(((await db.trips.get(U('t1'))) as Trip).updatedAt).toBe(T0 + 1000);
  });
});

describe('integrity', () => {
  it('setRegionStatus rejects malformed ids; deletePhoto ignores missing ids', async () => {
    await expect(setRegionStatus('hello world', 'visited', db)).rejects.toThrow();
    await deletePhoto(U('p9'), db);
    expect(await db.photos.count()).toBe(0);
  });
});

describe('settings', () => {
  it('era defaults to BE and is stored on this device', async () => {
    expect(await getEra(db)).toBe('be');
    await setEra('ce', db);
    expect(await getEra(db)).toBe('ce');
  });
});
