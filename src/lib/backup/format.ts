// The backup .zip layout (ARCHITECTURE §9) and the import limits (PHASE1 R2b).
import * as v from 'valibot';
import type { Photo } from '../db/schema';

export const BACKUP_APP = 'atlasscrap';
/** Bumped only with a migration in import.ts (MIGRATIONS). Independent of the Dexie version. */
export const SCHEMA_VERSION = 3;

export const ZIP_LIMITS = {
  zipBytes: 4 * 1024 ** 3,
  entries: 20_050,
  manifestBytes: 64 * 1024,
  jsonBytes: 32 * 1024 ** 2,
  displayBytes: 8 * 1024 ** 2,
  thumbBytes: 1024 ** 2,
  ratio: 100, // uncompressed / compressed, per entry
} as const;

export const MANIFEST = 'manifest.json';
export const DATA = {
  regions: 'data/regions.json',
  trips: 'data/trips.json',
  photos: 'data/photos.json',
  companions: 'data/companions.json', // since version 3
} as const;

const ext = (mime: Photo['mime']) => (mime === 'image/jpeg' ? 'jpg' : 'webp');
export const displayPath = (p: Pick<Photo, 'id' | 'mime'>) => `photos/${p.id}.${ext(p.mime)}`;
export const thumbPath = (p: Pick<Photo, 'id' | 'mime'>) => `photos/thumb/${p.id}.${ext(p.mime)}`;

export const manifestSchema = v.strictObject({
  app: v.string(),
  schemaVersion: v.pipe(v.number(), v.integer(), v.minValue(1)),
  exportedAt: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(8.64e15)), // a valid Date
  appVersion: v.pipe(v.string(), v.maxLength(50)),
  counts: v.strictObject({
    regions: v.pipe(v.number(), v.integer(), v.minValue(0)),
    trips: v.pipe(v.number(), v.integer(), v.minValue(0)),
    photos: v.pipe(v.number(), v.integer(), v.minValue(0)),
    companions: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  }),
});
export type Manifest = v.InferOutput<typeof manifestSchema>;

/** `atlasscrap-backup-2026-12-14.zip`, local date. Only digits come from outside, so the name is safe (R7). */
export function backupFileName(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `atlasscrap-backup-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`;
}
