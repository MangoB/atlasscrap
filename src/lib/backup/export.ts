// Writes the whole database to a backup .zip (ARCHITECTURE §9). Photos are already compressed: stored, not deflated.
import { BlobReader, BlobWriter, TextReader, ZipWriter, configure } from '@zip.js/zip.js';
import * as v from 'valibot';
import { version as APP_VERSION } from '../../../package.json';
import { db as defaultDb, isLive, type AtlasDb, type Photo } from '../db/schema';
import { rowSchemas } from '../db/validate';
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

export const LAST_BACKUP_KEY = 'lastBackupAt';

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
}

/**
 * Streams the backup into `out` (e.g. a file from showSaveFilePicker), or returns it as a Blob when `out`
 * is omitted. Records the time in the device settings for the backup reminder.
 */
export async function exportBackup(
  out?: WritableStream<Uint8Array>,
  { db = defaultDb, signal, onProgress }: ExportOptions = {},
): Promise<Blob | undefined> {
  // one read transaction: a consistent snapshot of the rows
  const [regions, trips, photos] = await db.transaction('r', db.regions, db.trips, db.photos, () =>
    Promise.all([db.regions.toArray(), db.trips.toArray(), db.photos.toArray()]),
  );
  // the same rules as import, so an export is always importable
  const s = rowSchemas();
  for (const [schema, rows] of [
    [s.regions, regions],
    [s.trips, trips],
    [s.photos, photos],
  ] as const) {
    if (!v.safeParse(schema, rows).success) throw new BackupLimitError('rows');
  }
  const live = photos.filter(isLive<Photo>);
  const json = {
    [DATA.regions]: JSON.stringify(regions),
    [DATA.trips]: JSON.stringify(trips),
    [DATA.photos]: JSON.stringify(photos),
  };
  if (Object.values(json).some((t) => t.length * 3 > ZIP_LIMITS.jsonBytes))
    throw new BackupLimitError('size');
  if (4 + live.length * 2 > ZIP_LIMITS.entries) throw new BackupLimitError('entries');
  const bytes = live.reduce((n, p) => n + p.bytes, 0);
  if (bytes > ZIP_LIMITS.zipBytes * 0.95) throw new BackupLimitError('size');

  const manifest: Manifest = {
    app: BACKUP_APP,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: Date.now(),
    appVersion: APP_VERSION,
    counts: { regions: regions.length, trips: trips.length, photos: photos.length },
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
        const row = await db.photoBlobs.get([p.id, variant]);
        if (!row) throw new Error(`missing ${variant} for photo ${p.id}`);
        await zip.add(path, new BlobReader(row.blob));
      }
      onProgress?.(i + 1, live.length);
    }
    const result = await zip.close();
    await db.settings.put({ key: LAST_BACKUP_KEY, value: manifest.exportedAt });
    return out ? undefined : (result as Blob);
  } catch (e) {
    if (out) await out.abort(e).catch(() => {});
    throw e;
  }
}
