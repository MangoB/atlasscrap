// Writes the whole database to a backup .zip (ARCHITECTURE §9). Photos are already compressed: stored, not deflated.
import { BlobReader, BlobWriter, TextReader, ZipWriter, configure } from '@zip.js/zip.js';
import * as v from 'valibot';
import { version as APP_VERSION } from '../../../package.json';
import { db as defaultDb, isLive, type AtlasDb, type Photo } from '../db/schema';
import { LIMITS_ROWS, rowSchemas, TOMBSTONE_LIMIT } from '../db/validate';
import {
  BACKUP_APP,
  DATA,
  displayPath,
  MANIFEST,
  SCHEMA_VERSION,
  thumbPath,
  ZIP_LIMITS,
  type Manifest,
} from './format';

configure({ useWebWorkers: false }); // zip.js workers would need blob: in worker-src (CSP R8)

import { LAST_BACKUP_KEY } from './reminder';
export { LAST_BACKUP_KEY };

/** The data would make a backup this app could not import again (R2b): refuse up front (AC-B1). */
export class BackupLimitError extends Error {
  constructor(public what: 'size' | 'entries' | 'rows') {
    super(what);
  }
}

export interface ExportOptions {
  db?: AtlasDb;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Gets the time this backup covers. Default: noted at once as the last backup (for the reminder). */
  record?: (coversUntil: number) => unknown;
}

export const noteBackup = (at: number, db = defaultDb) =>
  db.settings.put({ key: LAST_BACKUP_KEY, value: at });

/**
 * Streams the backup into `out` (e.g. a file from showSaveFilePicker), or returns it as a Blob when `out`
 * is omitted.
 */
export async function exportBackup(
  out?: WritableStream<Uint8Array>,
  { db = defaultDb, signal, onProgress, record = (at) => noteBackup(at, db) }: ExportOptions = {},
): Promise<Blob | undefined> {
  const startedAt = Date.now(); // before the read: later edits are not in this backup
  // one read transaction: rows and photo files from the same moment (blobs are handles, not bytes)
  const [regions, trips, photos, companions, files] = await db.transaction(
    'r',
    [db.regions, db.trips, db.photos, db.companions, db.photoBlobs],
    () =>
      Promise.all([
        db.regions.toArray(),
        db.trips.toArray(),
        db.photos.toArray(),
        db.companions.toArray(),
        db.photoBlobs.toArray(),
      ]),
  );
  const live = photos.filter(isLive<Photo>);
  if (
    live.length > LIMITS_ROWS.photos ||
    trips.filter(isLive).length > LIMITS_ROWS.trips ||
    regions.filter(isLive).length > LIMITS_ROWS.regions ||
    [regions, trips, photos].some((t) => t.filter((r) => !isLive(r)).length > TOMBSTONE_LIMIT)
  )
    throw new BackupLimitError('rows');
  // the same rules as import, so an export is always importable; "now" is at least the newest row,
  // so a device clock that went back does not block backups
  const newest = Math.max(
    0,
    ...[regions, trips, photos, companions].flat().map((r) => r.updatedAt),
  );
  const s = rowSchemas(Math.max(Date.now(), newest));
  for (const [schema, rows] of [
    [s.regions, regions],
    [s.trips, trips],
    [s.photos, photos],
    [s.companions, companions],
  ] as const) {
    const r = v.safeParse(schema, rows);
    if (!r.success) throw new Error(`invalid data: ${r.issues[0].message}`);
  }
  const blobOf = new Map(files.map((f) => [`${f.photoId}/${f.variant}`, f.blob]));
  const json = {
    [DATA.regions]: JSON.stringify(regions),
    [DATA.trips]: JSON.stringify(trips),
    [DATA.photos]: JSON.stringify(photos),
    [DATA.companions]: JSON.stringify(companions),
  };
  if (Object.values(json).some((t) => t.length * 3 > ZIP_LIMITS.jsonBytes))
    throw new BackupLimitError('size');
  if (5 + live.length * 2 > ZIP_LIMITS.entries) throw new BackupLimitError('entries');
  const bytes = live.reduce((n, p) => n + p.bytes, 0);
  if (bytes > ZIP_LIMITS.zipBytes * 0.95) throw new BackupLimitError('size');

  const manifest: Manifest = {
    app: BACKUP_APP,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: startedAt,
    appVersion: APP_VERSION,
    counts: {
      regions: regions.length,
      trips: trips.length,
      photos: photos.length,
      companions: companions.length,
    },
  };
  const blobOut = out ? undefined : new BlobWriter('application/zip');
  const zip = new ZipWriter(out ?? blobOut!, { level: 0, signal });
  try {
    await zip.add(MANIFEST, new TextReader(JSON.stringify(manifest)));
    for (const [name, text] of Object.entries(json)) await zip.add(name, new TextReader(text));
    for (const [i, p] of live.entries()) {
      signal?.throwIfAborted();
      for (const [variant, path] of [
        ['display', displayPath(p)],
        ['thumb', thumbPath(p)],
      ] as const) {
        const blob = blobOf.get(`${p.id}/${variant}`);
        if (!blob) throw new Error(`missing ${variant} for photo ${p.id}`);
        await zip.add(path, new BlobReader(blob));
      }
      onProgress?.(i + 1, live.length);
    }
    const result = await zip.close();
    // newest row at least: with a clock set back, rows can be "newer" than the export
    await record(Math.max(startedAt, newest));
    return out ? undefined : (result as Blob);
  } catch (e) {
    if (out) await out.abort(e).catch(() => {});
    throw e;
  }
}
