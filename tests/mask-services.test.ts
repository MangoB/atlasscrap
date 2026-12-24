import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type AtlasDb, type RegionState } from '../src/lib/db/schema';
import { clampMask } from '../src/lib/mask/math';
import type { ProcessedPhoto } from '../src/lib/photos/process';
import {
  addPhoto,
  addRegionPhoto,
  clearMask,
  discardRegionPhoto,
  countMasksOf,
  deletePhoto,
  deleteTrip,
  PhotoGoneError,
  saveTrip,
  setMask,
  setRegionStatus,
  undoAutoStatus,
} from '../src/lib/db/services';
import { exportBackup } from '../src/lib/backup/export';

const U = (name: string) =>
  `00000000-0000-4000-8000-${Buffer.from(name).toString('hex').padStart(12, '0')}`;
const T0 = Date.UTC(2026, 11, 13);
let db: AtlasDb;
let n = 0;
beforeEach(() => {
  db = openDb(`mask-${++n}`);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
});
afterEach(async () => {
  vi.useRealTimers();
  await db.delete();
});
const tick = () => vi.setSystemTime(Date.now() + 1000);

const processed = (sha: string): ProcessedPhoto => ({
  display: new Blob(['d']),
  thumb: new Blob(['t']),
  width: 2048,
  height: 1536,
  mime: 'image/webp',
  sha256: sha,
});
const trip = (id: string, regionIds: string[]) =>
  saveTrip({ id, title: '', startDate: '2019-05', regionIds, companions: [], note: '' }, db);
const row = async (id: string) => (await db.regions.get(id)) as RegionState | undefined;
const live = async (id: string) => {
  const p = await db.photos.get(id);
  return !!p && !('deleted' in p);
};
const pose = { offsetX: 0.1, offsetY: -0.2, scale: 1.5 };

describe('photos on the map (AC-K3, K7–K9)', () => {
  it('saves whatever the editor allows, also far off in a thin shape', async () => {
    await trip(U('t1'), ['TH-50']);
    const p = await addPhoto(U('t1'), processed('1'.repeat(64)), {}, db);
    const chile = [
      [0, 0],
      [20, 400],
    ] as [[number, number], [number, number]];
    const far = { offsetX: 1e9, offsetY: -1e9, scale: 8, rotation: 45 };
    const m = clampMask(chile, { w: 2048, h: 1536 }, far);
    expect(Math.abs(m.offsetX)).toBeGreaterThan(10);
    await setMask('TH-50', { photoId: p, ...m }, db);
    expect((await row('TH-50'))?.mask).toEqual({ photoId: p, ...m });
    await exportBackup(undefined, { db }); // throws on a row that could not be imported again
  });

  it('setMask keeps status and autoFrom, creates a none row, refuses a deleted photo', async () => {
    await trip(U('t1'), ['TH-50']);
    const p = await addPhoto(U('t1'), processed('1'.repeat(64)), {}, db);
    tick();
    await setMask('TH-50', { photoId: p, ...pose }, db);
    expect(await row('TH-50')).toMatchObject({
      status: 'visited',
      autoFrom: 'none',
      mask: { photoId: p, ...pose },
      updatedAt: T0 + 1000,
    });
    await setMask('TH-10', { photoId: p, ...pose }, db);
    expect(await row('TH-10')).toMatchObject({ status: 'none', parentId: 'THA' });
    // status changes keep the photo
    await setRegionStatus('TH-10', 'lived', db);
    expect((await row('TH-10'))?.mask?.photoId).toBe(p);
    await expect(setMask('TH-11', { photoId: U('nope'), ...pose }, db)).rejects.toBeInstanceOf(
      PhotoGoneError,
    );
  });

  it('never stores a value a backup would reject', async () => {
    const p = await addRegionPhoto(processed('2'.repeat(64)), db);
    for (const bad of [
      { offsetX: NaN },
      { scale: 0 },
      { scale: 1000 },
      { offsetY: 10_001 },
      { photoId: 'x' },
    ])
      await expect(setMask('JPN', { photoId: p, ...pose, ...bad }, db)).rejects.toThrow();
    await expect(setMask('<svg>', { photoId: p, ...pose }, db)).rejects.toThrow();
    await setMask('JPN', { photoId: p, ...pose, extra: 1 } as never, db);
    expect((await row('JPN'))?.mask).not.toHaveProperty('extra');
    // export still works with masks in the data
    await exportBackup(undefined, { db });
  });

  it('a place photo is reused by hash and deleted once no place shows it', async () => {
    const a = await addRegionPhoto(processed('3'.repeat(64)), db);
    expect(await addRegionPhoto(processed('3'.repeat(64)), db)).toBe(a);
    expect(await db.photos.get(a)).not.toHaveProperty('tripId');
    await setMask('JPN', { photoId: a, ...pose }, db);
    await setMask('KOR', { photoId: a, ...pose }, db);
    await clearMask('JPN', db);
    expect(await live(a)).toBe(true); // KOR still shows it
    const b = await addRegionPhoto(processed('4'.repeat(64)), db);
    expect(await setMask('KOR', { photoId: b, ...pose }, db)).toMatchObject({ dropped: true }); // replaced
    expect(await live(a)).toBe(false);
    expect(await db.photoBlobs.where('photoId').equals(a).count()).toBe(0);
    expect(await clearMask('KOR', db)).toMatchObject({ photoId: b });
    expect(await live(b)).toBe(false);
    expect(await clearMask('KOR', db)).toBeUndefined();
  });

  it('an upload discarded by cancelling the editor is deleted again, unless something uses it', async () => {
    const a = await addRegionPhoto(processed('9'.repeat(64)), db);
    await discardRegionPhoto(a, db);
    expect(await live(a)).toBe(false);
    const b = await addRegionPhoto(processed('a'.repeat(64)), db);
    await setMask('JPN', { photoId: b, ...pose }, db);
    expect(await addRegionPhoto(processed('a'.repeat(64)), db)).toBe(b); // reused
    await discardRegionPhoto(b, db); // cancelled the second use: the first still shows it
    expect(await live(b)).toBe(true);
    await trip(U('t1'), ['JPN']);
    const c = await addPhoto(U('t1'), processed('b'.repeat(64)), {}, db);
    await discardRegionPhoto(c, db); // a trip photo is never deleted here
    expect(await live(c)).toBe(true);
  });

  it('a trip photo is never deleted by clearing its mask; undo puts it back', async () => {
    await trip(U('t1'), ['JPN']);
    const p = await addPhoto(U('t1'), processed('5'.repeat(64)), {}, db);
    await setMask('JPN', { photoId: p, ...pose }, db);
    const before = await clearMask('JPN', db);
    expect(await live(p)).toBe(true);
    await setMask('JPN', before!, db);
    expect((await row('JPN'))?.mask).toEqual({ photoId: p, ...pose });
    const q = await addPhoto(U('t1'), processed('c'.repeat(64)), {}, db);
    const res = await setMask('JPN', { photoId: q, ...pose }, db);
    expect(res.dropped).toBe(false);
    expect(res.before?.photoId).toBe(p);
  });

  it('deleting a photo or its trip clears the masks that show it', async () => {
    await trip(U('t1'), ['TH-50', 'TH-57']);
    const a = await addPhoto(U('t1'), processed('6'.repeat(64)), {}, db);
    const b = await addPhoto(U('t1'), processed('7'.repeat(64)), {}, db);
    await setMask('TH-50', { photoId: a, ...pose }, db);
    await setMask('TH-57', { photoId: b, ...pose }, db);
    await setMask('JPN', { photoId: b, ...pose }, db);
    expect(await countMasksOf([a, b], db)).toBe(3);
    tick();
    await deletePhoto(a, db);
    expect(await row('TH-50')).not.toHaveProperty('mask');
    expect((await row('TH-50'))?.updatedAt).toBe(T0 + 1000);
    tick();
    await deleteTrip(U('t1'), db);
    for (const id of ['TH-57', 'JPN']) expect(await row(id)).not.toHaveProperty('mask');
    expect(await countMasksOf([a, b], db)).toBe(0);
  });

  it('auto-status undo and revert keep the mask', async () => {
    const p = await addRegionPhoto(processed('8'.repeat(64)), db);
    await setMask('TH-50', { photoId: p, ...pose }, db);
    const changes = await trip(U('t1'), ['TH-50']);
    await undoAutoStatus(changes, db);
    expect((await row('TH-50'))?.mask?.photoId).toBe(p);
    await trip(U('t2'), ['TH-50']);
    await deleteTrip(U('t1'), db);
    await deleteTrip(U('t2'), db); // no trip names it any more: back to 'none'
    expect(await row('TH-50')).toMatchObject({ status: 'none', mask: { photoId: p } });
  });
});

describe('collage (Phase 5)', () => {
  const more = (...ids: string[]) => ({
    layout: 'grid' as const,
    more: ids.map((photoId) => ({ photoId, ...pose })),
  });
  const placePhoto = (c: string) => addRegionPhoto(processed(c.repeat(64)), db);

  it('deleting a photo keeps the rest, which move up; the last one clears the place', async () => {
    const [a, b, c] = [await placePhoto('a'), await placePhoto('b'), await placePhoto('c')];
    await setMask('JPN', { photoId: a, ...pose, collage: more(b, c) }, db);
    expect(await countMasksOf([c], db)).toBe(1);
    tick();
    await deletePhoto(a, db);
    expect((await row('JPN'))?.mask).toEqual({ photoId: b, ...pose, collage: more(c) });
    await deletePhoto(c, db);
    expect((await row('JPN'))?.mask).toEqual({ photoId: b, ...pose });
    await deletePhoto(b, db);
    expect((await row('JPN'))?.mask).toBeUndefined();
  });

  it('a place photo is deleted once it leaves the collage, unless shown elsewhere', async () => {
    const [a, b, c] = [await placePhoto('a'), await placePhoto('b'), await placePhoto('c')];
    await setMask('JPN', { photoId: a, ...pose, collage: more(b, c) }, db);
    await setMask('FRA', { photoId: c, ...pose }, db);
    const { before, dropped } = await setMask('JPN', { photoId: b, ...pose }, db);
    expect(before?.collage?.more).toHaveLength(2);
    expect(dropped).toBe(true);
    expect([await live(a), await live(b), await live(c)]).toEqual([false, true, true]);
    await clearMask('JPN', db);
    expect(await live(b)).toBe(false);
  });

  it('refuses a missing photo and more than four, and writes nothing', async () => {
    const a = await placePhoto('a');
    await expect(
      setMask('JPN', { photoId: a, ...pose, collage: more(U('gone')) }, db),
    ).rejects.toThrow(PhotoGoneError);
    await expect(
      setMask('JPN', { photoId: a, ...pose, collage: more(a, a, a, a) }, db),
    ).rejects.toThrow('invalid region');
    expect(await row('JPN')).toBeUndefined();
  });
});
