import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  avatarBytes,
  AVATAR_CHARS,
  companionKey,
  defaultColor,
  initialOf,
} from '../src/lib/companions';
import { openDb, type AtlasDb } from '../src/lib/db/schema';
import { deleteTrip, pruneCompanions, saveTrip, setCompanion } from '../src/lib/db/services';
import { rowSchemas } from '../src/lib/db/validate';
import { cleanAvatar } from '../src/lib/photos/avatar';
import { webpOf } from './webp';
import * as v from 'valibot';

const ID = '00000000-0000-4000-8000-000000000001';
let n = 0;
const dbs: Dexie[] = [];
const fresh = (name = `companions-${++n}`) => {
  const db = openDb(name);
  dbs.push(db);
  return db;
};
afterEach(async () => {
  await Promise.all(dbs.splice(0).map((d) => d.delete()));
});
const trip = (db: AtlasDb, companions: string[]) =>
  saveTrip({ id: ID, title: '', startDate: '2024', regionIds: ['JPN'], companions, note: '' }, db);
const avatarOf = async (w: number, h: number) =>
  `data:image/webp;base64,${Buffer.from(await webpOf(w, h).arrayBuffer()).toString('base64')}`;

describe('companion looks', () => {
  it('one key per person, a steady first colour', () => {
    expect(companionKey('  MAI  Ch ')).toBe('mai ch');
    expect(companionKey('มะลิ')).toBe('มะลิ');
    expect(defaultColor('mai')).toBe(defaultColor(companionKey('Mai')));
  });

  it.each([
    ['Mai', 'M'],
    ['เมย์', 'ม'],
    ['แม่', 'ม'],
    ['น้องเอ', 'น'],
    ['👨‍👩‍👧 family', '👨‍👩‍👧'],
    ['เ', 'เ'],
  ])('%s is shown as %s without a photo', (name, initial) => expect(initialOf(name)).toBe(initial));

  it('is kept while a trip names the person and forgotten afterwards', async () => {
    const db = fresh();
    await trip(db, ['Mai', 'İ'.repeat(80)]);
    const avatar = await avatarOf(128, 128);
    await setCompanion('Mai', { color: 'mint', avatar }, db);
    await setCompanion('mai', { color: 'blue', avatar }, db); // the same person
    await setCompanion('İ'.repeat(80), { color: 'gray' }, db); // the longest key
    await pruneCompanions(db);
    expect(await db.companions.toArray()).toHaveLength(2);
    expect(await db.companions.get('mai')).toMatchObject({ color: 'blue', avatar });
    await deleteTrip(ID, db);
    expect(await db.companions.count()).toBe(2); // an edit alone forgets nothing
    await pruneCompanions(db); // set today: maybe for a new trip not saved yet
    expect(await db.companions.count()).toBe(2);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 86_400_000 });
    await pruneCompanions(db);
    vi.useRealTimers();
    expect(await db.companions.count()).toBe(0);
  });

  it('refuses what a backup could not bring back', async () => {
    const db = fresh();
    await expect(setCompanion('  ', { color: 'pink' }, db)).rejects.toThrow();
    await expect(setCompanion('A', { color: '#fff' as 'pink' }, db)).rejects.toThrow();
    for (const avatar of [
      'https://example.com/a.webp',
      'data:image/svg+xml;base64,AAAA',
      'data:image/webp;base64,AAA', // not whole
      `data:image/webp;base64,${'A'.repeat(AVATAR_CHARS)}`,
    ])
      await expect(setCompanion('A', { color: 'pink', avatar }, db)).rejects.toThrow();
    expect(await db.companions.count()).toBe(0);
    const row = { key: 'a', color: 'pink', updatedAt: 1 };
    const ok = (rows: unknown) => v.safeParse(rowSchemas().companions, rows).success;
    expect(ok([row])).toBe(true);
    expect(ok([row, row])).toBe(false);
    expect(ok([{ ...row, key: 'A' }])).toBe(false);
    expect(ok([{ ...row, extra: 1 }])).toBe(false);
  });

  it('cleanAvatar takes a small picture only', async () => {
    const small = await avatarOf(128, 128);
    expect(cleanAvatar(avatarBytes(small))).toBe(small);
    expect(cleanAvatar(avatarBytes(await avatarOf(129, 64)))).toBeNull();
    expect(cleanAvatar(new TextEncoder().encode('<svg/>'))).toBeNull();
    expect(cleanAvatar(null)).toBeNull();
  });

  it('a database from before Phase 5 opens with everything in it', async () => {
    const name = `companions-${++n}`;
    const old = new Dexie(name);
    old.version(1).stores({
      regions: 'regionId, parentId, status, updatedAt',
      trips: 'id, year, startDate, *regionIds, *companions, updatedAt',
      photos: 'id, tripId, sha256, updatedAt',
      photoBlobs: '[photoId+variant]',
      settings: 'key',
      importStaging: '[photoId+variant]',
    });
    const row = { id: ID, companions: ['Mai'], regionIds: ['JPN'], updatedAt: 1 };
    await old.table('trips').put(row);
    await old.table('settings').put({ key: 'eraDisplay', value: 'be' });
    old.close();
    const db = fresh(name);
    expect(await db.trips.get(ID)).toEqual(row);
    expect(await db.settings.get('eraDisplay')).toEqual({ key: 'eraDisplay', value: 'be' });
    expect(await db.companions.count()).toBe(0);
  });
});
