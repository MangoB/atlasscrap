// Reads a backup .zip (trust boundary: R2, R2b, R3, R4). Two steps, so the user sees counts before anything
// changes (AC-B3): readBackup validates everything and copies photos into importStaging (outside any
// transaction, the spike's PrematureCommitError), then commitBackup swaps them in with one transaction (AC-B4).
import { BlobReader, ZipReader, configure, type Entry, type FileEntry } from '@zip.js/zip.js';
import * as v from 'valibot';
import { avatarBytes } from '../companions';
import { cleanAvatar } from '../photos/avatar';
import { stripMetadata } from '../photos/metadata';
import { DISPLAY_EDGE, THUMB_EDGE, toStored } from '../photos/process';
import { imageSize } from './imageSize';
import { mergeTable, type Rec } from '../db/merge';
import {
  db as defaultDb,
  isLive,
  type AtlasDb,
  type Companion,
  type Photo,
  type PhotoBlob,
  type RegionRow,
  type TripRow,
  type PhotoRow,
} from '../db/schema';
import { LIMITS_ROWS, rowSchemas, TOMBSTONE_LIMIT } from '../db/validate';
import { DATA_IMPORTED_KEY } from './reminder';
import {
  BACKUP_APP,
  DATA,
  displayPath,
  MANIFEST,
  manifestSchema,
  SCHEMA_VERSION,
  thumbPath,
  ZIP_LIMITS,
} from './format';

configure({ useWebWorkers: false });

export type ImportErrorCode =
  | 'not-zip' // not a zip, or no manifest
  | 'wrong-app'
  | 'newer' // made by a newer version of the app
  | 'too-large'
  | 'unsafe' // ambiguous zip, encrypted, bad ratio, oversized entry, wrong file type
  | 'invalid' // data does not pass the schema
  | 'missing-file' // a photo listed in the data has no file
  | 'too-many' // merged result would exceed the row limits
  | 'quota'
  | 'busy' // another tab is importing
  | 'cancelled';

export class ImportError extends Error {
  constructor(
    public code: ImportErrorCode,
    detail = '',
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

/** Older backups are upgraded step by step: MIGRATIONS[n] turns version n data into n + 1. */
type Data = { regions: unknown; trips: unknown; photos: unknown; companions?: unknown };
const MIGRATIONS: Record<number, (d: Data) => Data> = {
  1: (d) => d, // 2 adds mask.collage; every version 1 row is still valid
  2: (d) => ({ ...d, companions: [] }), // 3 adds how companions look
};

export interface Staged {
  regions: RegionRow[];
  trips: TripRow[];
  photos: PhotoRow[];
  companions: Companion[];
  exportedAt: number;
}

export interface ImportCounts {
  regions: number;
  trips: number;
  photos: number;
}

interface ReadOptions {
  db?: AtlasDb;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

const isFile = (e: Entry): e is FileEntry => !e.directory;

/** Reads one entry fully, refusing more than `max` bytes whatever its header claims. */
async function read(entry: FileEntry, max: number, signal?: AbortSignal): Promise<Uint8Array> {
  if (entry.encrypted) throw new ImportError('unsafe', `${entry.filename} is encrypted`);
  if (entry.uncompressedSize > max) throw new ImportError('unsafe', `${entry.filename} too large`);
  if (entry.uncompressedSize > Math.max(1, entry.compressedSize) * ZIP_LIMITS.ratio)
    throw new ImportError('unsafe', `${entry.filename} compression ratio`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const sink = new WritableStream<Uint8Array>({
    write(chunk) {
      size += chunk.length;
      if (size > max) throw new ImportError('unsafe', `${entry.filename} larger than declared`);
      chunks.push(chunk);
    },
  });
  try {
    await entry.getData(sink, { signal, checkSignature: true });
  } catch (e) {
    if (e instanceof ImportError) throw e;
    if (signal?.aborted) throw new ImportError('cancelled');
    throw new ImportError('unsafe', `${entry.filename}: ${(e as Error).message}`);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

async function readJson(entry: FileEntry | undefined, max: number, signal?: AbortSignal) {
  if (!entry) throw new ImportError('invalid', 'missing data file');
  const bytes = await read(entry, max, signal);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown;
  } catch {
    throw new ImportError('invalid', `${entry.filename} is not JSON`);
  }
}

const startsWith = (b: Uint8Array, sig: (number | null)[], at = 0) =>
  sig.every((x, i) => x === null || b[at + i] === x);
/** R4: only JPEG or WebP bytes, matching the declared type. */
function checkMagic(bytes: Uint8Array, mime: Photo['mime']) {
  const ok =
    mime === 'image/jpeg'
      ? startsWith(bytes, [0xff, 0xd8, 0xff])
      : startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8);
  if (!ok) throw new ImportError('unsafe', 'photo is not the declared type');
}

function checkSize(bytes: Uint8Array, edge: number, max: number) {
  if (bytes.length > max) throw new ImportError('unsafe', 'photo size');
  const size = imageSize(bytes);
  if (!size || size.width < 1 || size.height < 1 || Math.max(size.width, size.height) > edge)
    throw new ImportError('unsafe', 'photo size');
  return size;
}

/** Validates the whole backup and stages its photos. Nothing outside importStaging changes. */
export async function readBackup(
  file: Blob,
  { db = defaultDb, signal, onProgress }: ReadOptions = {},
): Promise<Staged> {
  if (file.size > ZIP_LIMITS.zipBytes) throw new ImportError('too-large');
  const zip = new ZipReader(new BlobReader(file), {
    checkAmbiguity: true,
    checkOverlappingEntry: true,
  });
  try {
    let entries: Entry[];
    try {
      entries = await zip.getEntries();
    } catch (e) {
      const msg = (e as Error).message ?? '';
      throw new ImportError(
        /ambiguous|overlap|duplicate|unsafe/i.test(msg) ? 'unsafe' : 'not-zip',
        msg,
      );
    }
    if (entries.length > ZIP_LIMITS.entries) throw new ImportError('unsafe', 'too many entries');
    // only exact, expected names are ever read: "../x", "/x" or "\x" can never match one (R2)
    const byName = new Map(entries.filter(isFile).map((e) => [e.filename, e]));

    const manifestEntry = byName.get(MANIFEST);
    if (!manifestEntry) throw new ImportError('not-zip', 'no manifest');
    const rawManifest = await readJson(manifestEntry, ZIP_LIMITS.manifestBytes, signal);
    // app and version first, loosely: a newer app may add manifest fields the strict schema refuses
    const head = v.safeParse(
      v.looseObject({ app: v.literal(BACKUP_APP), schemaVersion: v.number() }),
      rawManifest,
    );
    if (!head.success) throw new ImportError('wrong-app');
    if (head.output.schemaVersion > SCHEMA_VERSION) throw new ImportError('newer');
    const manifest = v.safeParse(manifestSchema, rawManifest);
    if (!manifest.success) throw new ImportError('invalid', 'manifest');

    let data: Data = {
      regions: await readJson(byName.get(DATA.regions), ZIP_LIMITS.jsonBytes, signal),
      trips: await readJson(byName.get(DATA.trips), ZIP_LIMITS.jsonBytes, signal),
      photos: await readJson(byName.get(DATA.photos), ZIP_LIMITS.jsonBytes, signal),
      ...(manifest.output.schemaVersion >= 3 && {
        companions: await readJson(byName.get(DATA.companions), ZIP_LIMITS.jsonBytes, signal),
      }),
    };
    for (let n = manifest.output.schemaVersion; n < SCHEMA_VERSION; n++) data = MIGRATIONS[n](data);

    const s = rowSchemas();
    const parse = <T>(schema: v.GenericSchema<unknown, T>, value: unknown, what: string) => {
      const r = v.safeParse(schema, value);
      if (!r.success) throw new ImportError('invalid', `${what}: ${r.issues[0].message}`);
      return r.output;
    };
    const staged: Staged = {
      regions: parse(s.regions, data.regions, 'regions') as RegionRow[],
      trips: parse(s.trips, data.trips, 'trips') as TripRow[],
      photos: parse(s.photos, data.photos, 'photos') as PhotoRow[],
      companions: parse(s.companions, data.companions, 'companions'),
      exportedAt: manifest.output.exportedAt,
    };

    for (const c of staged.companions) {
      if (!c.avatar) continue;
      const avatar = cleanAvatar(avatarBytes(c.avatar)); // same rules as photos: size, type, no EXIF
      if (!avatar) throw new ImportError('unsafe', 'companion photo');
      await checkThumb(new Blob([avatarBytes(avatar)!]));
      c.avatar = avatar;
    }

    const live = staged.photos.filter(isLive<Photo>);
    for (const p of live)
      if (!byName.has(displayPath(p)) || !byName.has(thumbPath(p)))
        throw new ImportError('missing-file', p.id);
    // R2b: what staging will really write (entries may be deflated up to 100:1), checked up front;
    // staging plus the final copy need about twice that in free space
    const unpacked = live.reduce(
      (n, p) =>
        n +
        byName.get(displayPath(p))!.uncompressedSize +
        byName.get(thumbPath(p))!.uncompressedSize,
      0,
    );
    if (unpacked > ZIP_LIMITS.zipBytes) throw new ImportError('too-large');
    const est = await navigator.storage?.estimate?.().catch(() => undefined);
    if (est?.quota !== undefined && est.usage !== undefined && est.quota - est.usage < unpacked * 2)
      throw new ImportError('quota');

    await db.importStaging.clear(); // leftovers of an earlier, abandoned import
    let batch: PhotoBlob[] = [];
    const flush = async () => {
      try {
        await db.importStaging.bulkPut(batch);
      } catch (e) {
        throw isQuota(e) ? new ImportError('quota') : e;
      }
      batch = [];
    };
    for (const [i, p] of live.entries()) {
      if (signal?.aborted) throw new ImportError('cancelled');
      const display = await read(byName.get(displayPath(p))!, ZIP_LIMITS.displayBytes, signal);
      const thumb = await read(byName.get(thumbPath(p))!, ZIP_LIMITS.thumbBytes, signal);
      checkMagic(display, p.mime);
      checkMagic(thumb, p.mime);
      // from the header, before anything decodes it: a tiny file can claim a 1 GB bitmap
      checkSize(display, DISPLAY_EDGE, ZIP_LIMITS.displayBytes);
      checkSize(thumb, THUMB_EDGE, ZIP_LIMITS.thumbBytes);
      const files = await cleanFiles(display, thumb, p);
      await checkThumb(files.thumb);
      // never above what the schema allows, or later backups would fail
      p.bytes = Math.min(files.display.size + files.thumb.size, ZIP_LIMITS.displayBytes);
      batch.push(
        { photoId: p.id, variant: 'display', blob: files.display },
        { photoId: p.id, variant: 'thumb', blob: files.thumb },
      );
      if (batch.length >= 40) await flush();
      onProgress?.(i + 1, live.length);
    }
    await flush();
    return staged;
  } catch (e) {
    await db.importStaging.clear().catch(() => {});
    throw e;
  } finally {
    await zip.close().catch(() => {});
  }
}

/** Both files without EXIF, GPS or anything else that is not the picture. Sets `p`'s size from them. */
async function cleanFiles(display: Uint8Array, thumb: Uint8Array, p: Photo) {
  const d = stripMetadata(display);
  const t = stripMetadata(thumb);
  const blob = (b: Uint8Array) => new Blob([b as BlobPart], { type: p.mime });
  if (d && t) {
    // again on what is left: a damaged file can lose its picture here and would spoil later backups
    checkSize(t, THUMB_EDGE, ZIP_LIMITS.thumbBytes);
    Object.assign(p, checkSize(d, DISPLAY_EDGE, ZIP_LIMITS.displayBytes));
    return { display: blob(d), thumb: blob(t) };
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob(display), { imageOrientation: 'from-image' });
  } catch {
    throw new ImportError('unsafe', 'photo cannot be cleaned');
  }
  try {
    const { width, height, mime, ...files } = await toStored(bitmap);
    Object.assign(p, { width, height, mime });
    return files;
  } finally {
    bitmap.close();
  }
}

/** R4: the thumbnail must decode and be thumbnail-sized (skipped where the platform cannot decode). */
async function checkThumb(blob: Blob) {
  if (typeof createImageBitmap !== 'function') return;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new ImportError('unsafe', 'thumbnail does not decode');
  }
  const big = Math.max(bitmap.width, bitmap.height) > THUMB_EDGE;
  bitmap.close();
  if (big) throw new ImportError('unsafe', 'thumbnail too large');
}

const isQuota = (e: unknown) =>
  e instanceof Error &&
  (e.name === 'QuotaExceededError' ||
    (e as { inner?: Error }).inner?.name === 'QuotaExceededError');

const liveCount = <T extends Rec>(local: T[], writes: T[], key: (r: T) => string) => {
  const rows = new Map(local.map((r) => [key(r), r]));
  for (const w of writes) rows.set(key(w), w);
  const all = [...rows.values()];
  const tombs = all.filter((r) => r.deleted).length;
  // tombstones have their own cap; over it counts as too many as well
  return tombs > TOMBSTONE_LIMIT ? Infinity : all.length - tombs;
};

/**
 * Applies a staged backup in one transaction. merge (default): newer row wins, tombstones respected.
 * replace: the backup becomes the data (settings stay). Returns how many rows were written per table.
 */
export async function commitBackup(
  staged: Staged,
  mode: 'merge' | 'replace',
  db: AtlasDb = defaultDb,
): Promise<ImportCounts> {
  const tables = [
    db.regions,
    db.trips,
    db.photos,
    db.companions,
    db.photoBlobs,
    db.importStaging,
    db.settings,
  ];
  try {
    return await db.transaction('rw', tables, async () => {
      const regionKey = (r: RegionRow) => r.regionId;
      const idKey = (r: { id: string }) => r.id;
      let regions = staged.regions;
      let trips = staged.trips;
      let photos = staged.photos;
      let companions = staged.companions;
      if (mode === 'replace') {
        await Promise.all([
          db.regions.clear(),
          db.trips.clear(),
          db.photos.clear(),
          db.companions.clear(),
          db.photoBlobs.clear(),
        ]);
      } else {
        const [lr, lt, lp, lc] = await Promise.all([
          db.regions.toArray(),
          db.trips.toArray(),
          db.photos.toArray(),
          db.companions.toArray(),
        ]);
        regions = mergeTable(lr, regions, regionKey);
        trips = mergeTable(lt, trips, idKey);
        photos = mergeTable(lp, photos, idKey);
        companions = mergeTable(lc, companions, (c) => c.key);
        if (
          liveCount(lr, regions, regionKey) > LIMITS_ROWS.regions ||
          liveCount(lt, trips, idKey) > LIMITS_ROWS.trips ||
          liveCount(lp, photos, idKey) > LIMITS_ROWS.photos ||
          liveCount(lc, companions, (c) => c.key) > LIMITS_ROWS.companions
        )
          throw new ImportError('too-many');
        // photos deleted by the backup lose their files
        const gone = photos.filter((p) => !isLive<Photo>(p)).map((p) => p.id);
        await db.photoBlobs.bulkDelete(
          gone.flatMap((id) => [
            [id, 'display'],
            [id, 'thumb'],
          ]) as [string, 'display' | 'thumb'][],
        );
      }
      await db.regions.bulkPut(regions);
      await db.trips.bulkPut(trips);
      await db.photos.bulkPut(photos);
      await db.companions.bulkPut(companions);
      for (const p of photos.filter(isLive<Photo>)) {
        const blobs = await db.importStaging
          .where('[photoId+variant]')
          .between([p.id, ''], [p.id, '￿'])
          .toArray();
        // staging must still hold this import's files; never write a photo without them
        if (blobs.length !== 2) throw new ImportError('missing-file', p.id);
        await db.photoBlobs.bulkPut(blobs);
      }
      await db.importStaging.clear();
      // badges stay quiet about what an import brought in
      await db.settings.put({ key: DATA_IMPORTED_KEY, value: Date.now() });
      return { regions: regions.length, trips: trips.length, photos: photos.length };
    });
  } catch (e) {
    await db.importStaging.clear().catch(() => {}); // the transaction rolled back; staging goes too
    if (e instanceof ImportError) throw e;
    throw isQuota(e) ? new ImportError('quota') : e;
  }
}

export const IMPORT_LOCK = 'atlasscrap-import';

/**
 * Abandons a staged import, unless an import (in any tab) holds the staging table. `wait` gives a just
 * terminated worker a moment to drop its lock.
 */
export async function discardStaged({ wait = false, db = defaultDb } = {}) {
  if (!navigator.locks) return db.importStaging.clear();
  await navigator.locks.request(
    IMPORT_LOCK,
    wait ? { signal: AbortSignal.timeout(3000) } : { ifAvailable: true },
    (l) => (l ? db.importStaging.clear() : undefined),
  );
}
