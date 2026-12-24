import 'fake-indexeddb/auto';
import { BlobReader, BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportBackup, BackupLimitError } from '../src/lib/backup/export';
import { commitBackup, ImportError, readBackup } from '../src/lib/backup/import';
import { backupFileName, SCHEMA_VERSION } from '../src/lib/backup/format';
import { openDb, type AtlasDb, type Photo } from '../src/lib/db/schema';
import {
  addPhoto,
  addRegionPhoto,
  deletePhoto,
  saveTrip,
  setCompanion,
  setMask,
  setRegionStatus,
} from '../src/lib/db/services';
import { webpOf } from './webp';

const U = (name: string) =>
  `00000000-0000-4000-8000-${Buffer.from(name).toString('hex').padStart(12, '0')}`;
const webp = (tag: string) => webpOf(4, 3, tag);

let n = 0;
const dbs: AtlasDb[] = [];
const fresh = () => {
  const db = openDb(`backup-${++n}`);
  dbs.push(db);
  return db;
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.UTC(2026, 11, 13));
});
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(dbs.splice(0).map((d) => d.delete()));
});

async function seed(db: AtlasDb, tag = 'a') {
  await saveTrip(
    {
      id: U(`t${tag}`),
      title: `Trip ${tag}`,
      startDate: '2019-05',
      regionIds: ['TH-50', 'XX-ZZ'],
      companions: ['Mai'],
      note: '',
    },
    db,
  );
  await setRegionStatus('JPN', 'want', db);
  const ids = [];
  for (const k of ['1', '2'])
    ids.push(
      await addPhoto(
        U(`t${tag}`),
        {
          sha256: (tag + k)
            .repeat(32)
            .slice(0, 64)
            .replace(/[^0-9a-f]/g, 'c'),
          width: 4,
          height: 3,
          mime: 'image/webp',
          display: webp(`d${tag}${k}`),
          thumb: webp(`t${tag}${k}`),
        },
        {},
        db,
      ),
    );
  return ids;
}
const dump = async (db: AtlasDb) => ({
  regions: await db.regions.toArray(),
  trips: await db.trips.toArray(),
  photos: await db.photos.toArray(),
  companions: await db.companions.toArray(),
  blobs: await Promise.all(
    (await db.photoBlobs.toArray()).map(async (b) => [b.photoId, b.variant, await b.blob.text()]),
  ),
});

async function zipOf(files: Record<string, string | Blob>, level = 0) {
  const w = new ZipWriter(new BlobWriter('application/zip'), { level });
  for (const [name, body] of Object.entries(files))
    await w.add(name, typeof body === 'string' ? new TextReader(body) : new BlobReader(body));
  return w.close();
}
const manifest = (extra = {}) =>
  JSON.stringify({
    app: 'atlasscrap',
    schemaVersion: 1,
    exportedAt: 1,
    appVersion: '0',
    counts: { regions: 0, trips: 0, photos: 0 },
    ...extra,
  });
const empty = { 'data/regions.json': '[]', 'data/trips.json': '[]', 'data/photos.json': '[]' };
const code = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e) => (e instanceof ImportError ? e.code : String(e)),
  );

describe('backup round trip (AC-B1, AC-B3)', () => {
  it('export then replace-import into an empty database gives the same data', async () => {
    const a = fresh();
    const [p1] = await seed(a);
    await deletePhoto(p1, a); // tombstones travel too
    const zip = (await exportBackup(undefined, { db: a }))!;
    expect((await a.settings.get('lastBackupAt'))?.value).toBe(Date.now());

    const b = fresh();
    const staged = await readBackup(zip, { db: b });
    expect(await b.importStaging.count()).toBe(2);
    expect(await b.regions.count()).toBe(0); // nothing applied before the user confirms
    await commitBackup(staged, 'replace', b);
    expect(await dump(b)).toEqual(await dump(a));
    expect(await b.importStaging.count()).toBe(0);
    expect((await b.trips.toArray())[0]).toMatchObject({ regionIds: ['TH-50', 'XX-ZZ'] });
    expect((await b.settings.get('dataImportedAt'))?.value).toBe(Date.now()); // badges stay quiet
  });

  it('photos on the map come back with the exact same position (AC-K16)', async () => {
    const a = fresh();
    const [p1] = await seed(a);
    const place = await addRegionPhoto(
      {
        sha256: 'e'.repeat(64),
        width: 4,
        height: 3,
        mime: 'image/webp',
        display: webp('dp'),
        thumb: webp('tp'),
      },
      a,
    );
    await setMask('TH-50', { photoId: p1, offsetX: 0.123456789, offsetY: -0.3, scale: 1.75 }, a);
    await setMask(
      'KOR',
      { photoId: place, offsetX: 0, offsetY: 0.05, scale: 7.9, rotation: 12 },
      a,
    );
    const zip = (await exportBackup(undefined, { db: a }))!;
    const b = fresh();
    await commitBackup(await readBackup(zip, { db: b }), 'replace', b);
    expect(await dump(b)).toEqual(await dump(a));
    expect(await b.regions.get('TH-50')).toMatchObject({
      mask: { photoId: p1, offsetX: 0.123456789, offsetY: -0.3, scale: 1.75 },
    });
    expect((await b.photos.get(place)) as Photo).not.toHaveProperty('tripId');
  });

  it('a collage comes back as it was; a version 1 backup with one photo per place still imports', async () => {
    const a = fresh();
    const [p1, p2] = await seed(a);
    const one = { photoId: p1, offsetX: 0, offsetY: 0, scale: 1 };
    const both = {
      ...one,
      collage: { layout: 'rows' as const, more: [{ ...one, photoId: p2, rotation: 15 }] },
    };
    await setMask('TH-50', both, a);
    const b = fresh();
    await commitBackup(
      await readBackup((await exportBackup(undefined, { db: a }))!, { db: b }),
      'replace',
      b,
    );
    expect(await b.regions.get('TH-50')).toMatchObject({ mask: both });

    const old = {
      'manifest.json': manifest({ schemaVersion: 1 }),
      ...empty,
      'data/regions.json': JSON.stringify([
        { regionId: 'TH-50', parentId: 'THA', status: 'visited', mask: one, updatedAt: 1 },
      ]),
    };
    expect((await readBackup(await zipOf(old), { db: fresh() })).regions[0]).toMatchObject({
      mask: one,
    });
  });

  const face = async (w = 128, tag = '') =>
    `data:image/webp;base64,${Buffer.from(await webpOf(w, w, tag).arrayBuffer()).toString('base64')}`;

  it('how companions look comes back; replace drops others, merge takes the newer', async () => {
    const a = fresh();
    await seed(a);
    await setCompanion('Mai', { color: 'mint', avatar: await face() }, a);
    const zip = (await exportBackup(undefined, { db: a }))!;
    const b = fresh();
    await setCompanion('Ann', { color: 'pink' }, b);
    await commitBackup(await readBackup(zip, { db: b }), 'replace', b);
    expect(await dump(b)).toEqual(await dump(a));

    vi.setSystemTime(Date.now() + 1000);
    await setCompanion('Mai', { color: 'blue' }, b);
    await setCompanion('Ann', { color: 'pink' }, b);
    await commitBackup(await readBackup(zip, { db: b }), 'merge', b);
    expect((await b.companions.toArray()).map((c) => [c.key, c.color, !!c.avatar])).toEqual([
      ['ann', 'pink', false],
      ['mai', 'blue', false],
    ]);
  });

  it('backups from before companions had looks import; a bad companion photo does not', async () => {
    const file = async (version: number, companions?: unknown) =>
      zipOf({
        'manifest.json': manifest({ schemaVersion: version }),
        ...empty,
        ...(companions ? { 'data/companions.json': JSON.stringify(companions) } : {}),
      });
    const read = async (z: Blob) => readBackup(z, { db: fresh() });
    expect((await read(await file(1))).companions).toEqual([]);
    expect((await read(await file(2))).companions).toEqual([]);
    expect(await code(read(await file(3)))).toBe('invalid'); // the file is part of version 3
    const row = { key: 'mai', color: 'mint', updatedAt: 1 };
    expect((await read(await file(3, [row]))).companions).toEqual([row]);
    expect(await code(read(await file(3, [{ ...row, avatar: await face(200) }])))).toBe('unsafe');
    expect(await code(read(await file(3, [{ ...row, avatar: 'javascript:alert(1)' }])))).toBe(
      'invalid',
    );
  });

  it('merge: the newer place row wins with its photo; a photo the other side lacks is accepted', async () => {
    const a = fresh();
    const b = fresh();
    const [p1] = await seed(a, 'a');
    await setMask('TH-50', { photoId: p1, offsetX: 0, offsetY: 0, scale: 2 }, a);
    vi.setSystemTime(Date.now() + 1000);
    await setRegionStatus('TH-50', 'lived', b); // newer on b, no photo
    await setMask('JPN', { photoId: (await seed(b, 'b'))[0], offsetX: 0, offsetY: 0, scale: 3 }, b);
    await b.photos.clear(); // b's photo is gone before the backup: the mask points nowhere
    await b.photoBlobs.clear();
    const fromB = (await exportBackup(undefined, { db: b }))!;
    await commitBackup(await readBackup(fromB, { db: a }), 'merge', a);
    expect(await a.regions.get('TH-50')).toMatchObject({ status: 'lived' });
    expect(await a.regions.get('TH-50')).not.toHaveProperty('mask'); // b's row was newer
    expect(await a.regions.get('JPN')).toMatchObject({ mask: { scale: 3 } }); // shown as colour
  });

  it('merge keeps both sides, newer wins, deletions travel', async () => {
    const a = fresh();
    const b = fresh();
    const [a1] = await seed(a, 'a');
    await seed(b, 'b');
    const fromA = (await exportBackup(undefined, { db: a }))!;
    await commitBackup(await readBackup(fromA, { db: b }), 'merge', b);
    expect(await b.trips.count()).toBe(2);
    expect((await b.photos.toArray()).length).toBe(4);
    expect(await b.photoBlobs.count()).toBe(8);

    vi.setSystemTime(Date.now() + 1000);
    await deletePhoto(a1, a);
    await setRegionStatus('JPN', 'visited', a);
    const counts = await commitBackup(
      await readBackup((await exportBackup(undefined, { db: a }))!, { db: b }),
      'merge',
      b,
    );
    expect(counts).toMatchObject({ photos: 1, regions: 1 }); // only the changes are written
    expect(await b.photos.get(a1)).toEqual({ id: a1, updatedAt: Date.now(), deleted: true });
    expect(await b.photoBlobs.count()).toBe(6);
    expect((await b.regions.get('JPN')) as { status: string }).toMatchObject({ status: 'visited' });
  });

  it('file name is the local date', () => {
    expect(backupFileName(new Date(2026, 0, 5))).toBe('atlasscrap-backup-2026-01-05.zip');
  });
});

describe('import refuses bad files (AC-B2, R2, R2b, R3, R4)', () => {
  const db = () => fresh();
  it('not a zip, wrong app, newer schema', async () => {
    expect(await code(readBackup(new Blob(['hello']), { db: db() }))).toBe('not-zip');
    expect(await code(readBackup(await zipOf({ 'a.txt': 'x' }), { db: db() }))).toBe('not-zip');
    expect(
      await code(
        readBackup(await zipOf({ 'manifest.json': manifest({ app: 'other' }), ...empty }), {
          db: db(),
        }),
      ),
    ).toBe('wrong-app');
    expect(
      await code(
        readBackup(await zipOf({ 'manifest.json': '{"app":"atlasscrap"}', ...empty }), {
          db: db(),
        }),
      ),
    ).toBe('wrong-app');
    expect(
      await code(
        readBackup(
          await zipOf({
            'manifest.json': manifest({ schemaVersion: SCHEMA_VERSION + 1 }),
            ...empty,
          }),
          {
            db: db(),
          },
        ),
      ),
    ).toBe('newer');
    expect(
      await code(readBackup(await zipOf({ 'manifest.json': manifest(), ...empty }), { db: db() })),
    ).toBe('ok');
  });

  it('invalid rows, prototype keys and missing photo files', async () => {
    const bad = (photos: string, trips = '[]') =>
      zipOf({
        'manifest.json': manifest(),
        ...empty,
        'data/trips.json': trips,
        'data/photos.json': photos,
      });
    expect(await code(readBackup(await bad('{}'), { db: db() }))).toBe('invalid');
    expect(await code(readBackup(await bad('[]', '[{"__proto__":{"x":1}}]'), { db: db() }))).toBe(
      'invalid',
    );
    expect(await code(readBackup(await bad('not json'), { db: db() }))).toBe('invalid');
    const photo: Photo = {
      id: U('p1'),
      caption: '<img src=x onerror=alert(1)>',
      width: 4,
      height: 3,
      mime: 'image/webp',
      bytes: 10,
      sha256: 'a'.repeat(64),
      order: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(await code(readBackup(await bad(JSON.stringify([photo])), { db: db() }))).toBe(
      'missing-file',
    );
    const withFiles = await zipOf({
      'manifest.json': manifest(),
      ...empty,
      'data/photos.json': JSON.stringify([photo]),
      [`photos/${photo.id}.webp`]: new Blob(['<svg/>']),
      [`photos/thumb/${photo.id}.webp`]: webp('t'),
    });
    expect(await code(readBackup(withFiles, { db: db() }))).toBe('unsafe'); // R4 magic bytes
  });

  it('bombs, oversized and duplicate entries, traversal names', async () => {
    const bomb = await zipOf(
      {
        'manifest.json': manifest(),
        ...empty,
        'data/regions.json': '[' + ' '.repeat(5_000_000) + ']',
      },
      9,
    );
    expect(await code(readBackup(bomb, { db: db() }))).toBe('unsafe'); // ratio > 100:1
    const huge = await zipOf({ 'manifest.json': manifest() + ' '.repeat(70 * 1024), ...empty });
    expect(await code(readBackup(huge, { db: db() }))).toBe('unsafe'); // manifest > 64 KiB
    const traversal = await zipOf({
      'manifest.json': manifest(),
      ...empty,
      '../evil.json': 'x',
      '/abs': 'x',
    });
    expect(await code(readBackup(traversal, { db: db() }))).toBe('unsafe'); // zip.js refuses such names
  });
});

describe('failures leave data as it was (AC-B4)', () => {
  it('a failing commit rolls back and clears staging', async () => {
    const a = fresh();
    await seed(a, 'a');
    const zip = (await exportBackup(undefined, { db: a }))!;
    const b = fresh();
    await seed(b, 'b');
    const before = await dump(b);
    const staged = await readBackup(zip, { db: b });
    vi.spyOn(b.photoBlobs, 'bulkPut').mockRejectedValueOnce(
      new DOMException('full', 'QuotaExceededError'),
    );
    expect(await code(commitBackup(staged, 'replace', b))).toBe('quota');
    expect(await dump(b)).toEqual(before);
    expect(await b.importStaging.count()).toBe(0);
  });

  it('a failing read clears staging and changes nothing', async () => {
    const a = fresh();
    await seed(a, 'a');
    const zip = (await exportBackup(undefined, { db: a }))!;
    const b = fresh();
    vi.spyOn(b.importStaging, 'bulkPut').mockRejectedValueOnce(
      new DOMException('full', 'QuotaExceededError'),
    );
    expect(await code(readBackup(zip, { db: b }))).toBe('quota');
    expect(await b.importStaging.count()).toBe(0);
    expect(await b.trips.count()).toBe(0);
  });
});

describe('limits (AC-B1)', () => {
  it('10,000 photos export and import back; the merged result may not exceed the limit', async () => {
    const a = fresh();
    await seed(a, 'a');
    const rows: Photo[] = Array.from({ length: 9_998 }, (_, i) => ({
      id: crypto.randomUUID(),
      tripId: U('ta'),
      caption: '',
      width: 4,
      height: 3,
      mime: 'image/webp',
      bytes: 20,
      sha256: 'f'.repeat(64),
      order: i + 2,
      createdAt: 1,
      updatedAt: 1,
    }));
    await a.photos.bulkPut(rows);
    await a.photoBlobs.bulkPut(
      rows.flatMap((p) => [
        { photoId: p.id, variant: 'display' as const, blob: webp('d') },
        { photoId: p.id, variant: 'thumb' as const, blob: webp('t') },
      ]),
    );
    const zip = (await exportBackup(undefined, { db: a }))!;
    const b = fresh();
    await commitBackup(await readBackup(zip, { db: b }), 'replace', b);
    expect(await b.photos.count()).toBe(10_000);

    const c = fresh();
    await seed(c, 'c'); // 2 more photos: merging would give 10,002
    expect(await code(commitBackup(await readBackup(zip, { db: c }), 'merge', c))).toBe('too-many');
    expect(await c.photos.count()).toBe(2);

    await a.photos.put({ ...rows[0], id: crypto.randomUUID() });
    await expect(exportBackup(undefined, { db: a })).rejects.toBeInstanceOf(BackupLimitError);
  }, 60_000);
});

describe('QA 1G fixes', () => {
  it('a newer backup with new manifest fields is "newer"; duplicate keys are invalid', async () => {
    const z = await zipOf({
      'manifest.json': manifest({ schemaVersion: SCHEMA_VERSION + 1, extra: 1 }),
      ...empty,
    });
    expect(await code(readBackup(z, { db: fresh() }))).toBe('newer');
    const trip = { id: U('t1'), updatedAt: 1, deleted: true };
    const dup = await zipOf({
      'manifest.json': manifest(),
      ...empty,
      'data/trips.json': JSON.stringify([trip, trip]),
    });
    expect(await code(readBackup(dup, { db: fresh() }))).toBe('invalid');
  });

  it('a thumbnail whose header claims a huge image is refused before decoding', async () => {
    const photo = {
      id: U('p1'),
      caption: '',
      width: 4,
      height: 3,
      mime: 'image/webp',
      bytes: 10,
      sha256: 'a'.repeat(64),
      order: 0,
      createdAt: 1,
      updatedAt: 1,
    };
    const z = await zipOf({
      'manifest.json': manifest(),
      ...empty,
      'data/photos.json': JSON.stringify([photo]),
      [`photos/${photo.id}.webp`]: webpOf(4, 3),
      [`photos/thumb/${photo.id}.webp`]: webpOf(16000, 16000),
    });
    expect(await code(readBackup(z, { db: fresh() }))).toBe('unsafe');
  });

  it('a damaged photo with nothing left after cleaning is refused; sizes come from the file', async () => {
    const a = fresh();
    const [p1] = await seed(a);
    const replace = async (blob: Blob) => {
      await a.photoBlobs.put({ photoId: p1, variant: 'display', blob });
      const b = fresh();
      return { b, read: readBackup((await exportBackup(undefined, { db: a }))!, { db: b }) };
    };
    const cut = new Uint8Array(await webpOf(4, 3).arrayBuffer());
    cut[4] = 4; // the RIFF size ends before the picture
    expect(await code((await replace(new Blob([cut]))).read)).toBe('unsafe');
    const { photos } = await (await replace(webpOf(40, 30))).read;
    expect(photos.find((p) => p.id === p1)).toMatchObject({ width: 40, height: 30 });
  });

  it('commit refuses photos whose staged files vanished (another tab cleared staging)', async () => {
    const a = fresh();
    await seed(a, 'a');
    const b = fresh();
    const staged = await readBackup((await exportBackup(undefined, { db: a }))!, { db: b });
    await b.importStaging.clear();
    expect(await code(commitBackup(staged, 'merge', b))).toBe('missing-file');
    expect(await b.photos.count()).toBe(0);
  });

  it('export works after the device clock went back', async () => {
    const a = fresh();
    vi.setSystemTime(Date.UTC(2027, 5, 1));
    await seed(a, 'a');
    vi.setSystemTime(Date.UTC(2026, 11, 13));
    expect(await exportBackup(undefined, { db: a })).toBeInstanceOf(Blob);
  });
});
