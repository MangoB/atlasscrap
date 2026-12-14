// All writes go through here: deletes leave tombstones, status rules live in one place.
import type { Era } from '../dates';
import { parsePartial } from '../dates';
import { isRegionId, parentOf } from '../geo/regions';
import * as v from 'valibot';
import type { ProcessedPhoto } from '../photos/process';
import { LIMITS_ROWS, rowSchemas } from './validate';
import { normalizeCompanions } from '../trips';
import {
  db as defaultDb,
  isLive,
  type AtlasDb,
  type Photo,
  type RegionState,
  type Status,
  type Trip,
} from './schema';

const now = () => Date.now();

export async function setRegionStatus(regionId: string, status: Status, db: AtlasDb = defaultDb) {
  if (!isRegionId(regionId)) throw new Error(`bad region id ${regionId}`);
  const row: RegionState = { regionId, parentId: parentOf(regionId), status, updatedAt: now() };
  await db.transaction('rw', db.regions, async () => {
    const prev = await db.regions.get(regionId);
    // keep fields set elsewhere (color, Phase 2 mask)
    await db.regions.put(isLive<RegionState>(prev) ? { ...prev, ...row } : row);
  });
}

/** What saveTrip changed automatically, so the "undo" toast can revert exactly that. */
export interface AutoStatusChange {
  regionId: string;
  before: Status;
  updatedAt: number; // the value written; undo only applies while the row still has it
}

// the cover is set with setCover only, so a trip form's autosave can never undo it
export type TripInput = Omit<Trip, 'year' | 'createdAt' | 'updatedAt' | 'coverPhotoId'> & {
  createdAt?: number;
};

/** Writes nothing a backup import would reject (validate.ts is the single source of rules). */
function assertValid<T>(schema: v.GenericSchema<T>, value: unknown, what: string) {
  const r = v.safeParse(schema, value);
  if (!r.success) throw new Error(`invalid ${what}: ${r.issues[0].message}`);
}

/**
 * Creates or updates a trip. Regions newly added to the trip that are none/want become visited
 * (lived never goes down). Removed regions keep their status.
 */
export async function saveTrip(
  input: TripInput,
  db: AtlasDb = defaultDb,
  { existing = false } = {}, // the caller knows the trip was saved before
): Promise<AutoStatusChange[]> {
  const start = parsePartial(input.startDate);
  if (!start) throw new Error('invalid startDate');
  const t = now();
  return db.transaction('rw', db.trips, db.regions, async () => {
    const prev = await db.trips.get(input.id);
    // deleted (maybe in another tab): a stale form must never bring it back
    // (or gone: another tab replaced all data with a backup without it)
    if ((prev && !isLive<Trip>(prev)) || (existing && !prev)) throw new TripGoneError();
    const before = new Set(isLive<Trip>(prev) ? prev.regionIds : []);
    // explicit fields only: unknown input keys never reach the database
    const trip: Trip = {
      id: input.id,
      title: input.title,
      startDate: input.startDate,
      ...(input.endDate ? { endDate: input.endDate } : {}),
      note: input.note,
      ...(isLive<Trip>(prev) && prev.coverPhotoId ? { coverPhotoId: prev.coverPhotoId } : {}),
      regionIds: [...new Set(input.regionIds)],
      companions: normalizeCompanions(input.companions),
      year: start.year,
      createdAt: isLive<Trip>(prev) ? prev.createdAt : (input.createdAt ?? t),
      updatedAt: t,
    };
    assertValid(rowSchemas(t).trip, trip, 'trip');
    await db.trips.put(trip);

    const changes: AutoStatusChange[] = [];
    for (const regionId of trip.regionIds) {
      if (before.has(regionId)) continue;
      const row = await db.regions.get(regionId);
      const status = isLive<RegionState>(row) ? row.status : 'none';
      if (status !== 'none' && status !== 'want') continue;
      const next: RegionState = isLive<RegionState>(row)
        ? { ...row, status: 'visited', updatedAt: t }
        : { regionId, parentId: parentOf(regionId), status: 'visited', updatedAt: t };
      await db.regions.put(next);
      changes.push({ regionId, before: status, updatedAt: t });
    }
    return changes;
  });
}

/** Reverts an auto-status change unless the user changed that region again since. */
export async function undoAutoStatus(
  changes: readonly AutoStatusChange[],
  db: AtlasDb = defaultDb,
) {
  const t = now();
  await db.transaction('rw', db.regions, async () => {
    for (const c of changes) {
      const row = await db.regions.get(c.regionId);
      if (!isLive<RegionState>(row) || row.updatedAt !== c.updatedAt || row.status !== 'visited')
        continue;
      // written as a new change (not the old row) so a merge with an older backup cannot resurrect "visited"
      await db.regions.put({ ...row, status: c.before, updatedAt: t });
    }
  });
}

/** Deletes a trip and its photos (tombstones + blobs). Region statuses do not change. */
export async function deleteTrip(id: string, db: AtlasDb = defaultDb) {
  const t = now();
  await db.transaction('rw', db.trips, db.photos, db.photoBlobs, async () => {
    const photoIds = (await db.photos.where('tripId').equals(id).primaryKeys()) as string[];
    await db.photos.bulkPut(
      photoIds.map((pid) => ({ id: pid, updatedAt: t, deleted: true as const })),
    );
    await deleteBlobs(db, photoIds);
    await db.trips.put({ id, updatedAt: t, deleted: true });
  });
}

/** Deletes one photo. If it was its trip's cover, the cover falls back to the first photo. */
export async function deletePhoto(id: string, db: AtlasDb = defaultDb) {
  const t = now();
  await db.transaction('rw', db.trips, db.photos, db.photoBlobs, async () => {
    const photo = await db.photos.get(id);
    if (!isLive<Photo>(photo)) return; // missing or already deleted: no stray tombstone
    if (photo.tripId) {
      const trip = await db.trips.get(photo.tripId);
      if (isLive<Trip>(trip) && trip.coverPhotoId === id) {
        await db.trips.put({ ...trip, coverPhotoId: undefined, updatedAt: t });
      }
    }
    await db.photos.put({ id, updatedAt: t, deleted: true });
    await deleteBlobs(db, [id]);
  });
}

function deleteBlobs(db: AtlasDb, photoIds: readonly string[]) {
  return db.photoBlobs.bulkDelete(
    photoIds.flatMap((pid) => [
      [pid, 'display'],
      [pid, 'thumb'],
    ]) as [string, 'display' | 'thumb'][],
  );
}

/** Companion names for autocomplete (tombstoned trips have no companions index entry). */
export async function companionNames(db: AtlasDb = defaultDb): Promise<string[]> {
  const names = (await db.trips.orderBy('companions').uniqueKeys()) as string[];
  // "Ann" and "ann" from different trips are one suggestion
  return [...new Map(names.map((n) => [n.toLocaleLowerCase(), n])).values()];
}

// Device-only settings
export async function getEra(db: AtlasDb = defaultDb): Promise<Era> {
  const v = (await db.settings.get('eraDisplay'))?.value;
  return v === 'ce' ? 'ce' : 'be';
}

export async function setEra(era: Era, db: AtlasDb = defaultDb) {
  await db.settings.put({ key: 'eraDisplay', value: era });
}

/** Thrown when the app already holds LIMITS_ROWS.photos photos (a backup must stay importable). */
export class PhotoLimitError extends Error {}
/** Thrown when the trip was deleted while its photo was being processed. */
export class TripGoneError extends Error {}
/** Thrown when the trip already has a photo from the same original file (AC-P3). */
export class DuplicateError extends Error {}

/** True when the trip already has a photo made from the same original file. */
export async function hasDuplicate(tripId: string, sha256: string, db: AtlasDb = defaultDb) {
  const rows = await db.photos.where('sha256').equals(sha256).toArray();
  return rows.some((p) => isLive<Photo>(p) && p.tripId === tripId);
}

/** Stores a processed photo at the end of its trip. Returns the new photo id. */
export async function addPhoto(
  tripId: string,
  p: ProcessedPhoto,
  { allowDuplicate = false } = {},
  db: AtlasDb = defaultDb,
) {
  const t = now();
  const id = crypto.randomUUID();
  return db.transaction('rw', db.trips, db.photos, db.photoBlobs, async () => {
    if (!isLive<Trip>(await db.trips.get(tripId))) throw new TripGoneError();
    // shortcut: counts live photos by a full scan; fine at 10k rows, index a flag if it gets slow
    const total = await db.photos.filter((r) => !('deleted' in r)).count();
    if (total >= LIMITS_ROWS.photos) throw new PhotoLimitError();
    // inside the transaction: two copies processed at once cannot both pass
    if (!allowDuplicate && (await hasDuplicate(tripId, p.sha256, db))) throw new DuplicateError();
    const siblings = (await db.photos.where('tripId').equals(tripId).toArray()) as Photo[];
    const row: Photo = {
      id,
      tripId,
      caption: '',
      ...(p.takenAt ? { takenAt: p.takenAt } : {}),
      ...(p.takenOffset ? { takenOffset: p.takenOffset } : {}),
      width: p.width,
      height: p.height,
      mime: p.mime,
      bytes: p.display.size + p.thumb.size,
      sha256: p.sha256,
      order: siblings.reduce((m, s) => Math.max(m, s.order + 1), 0),
      createdAt: t,
      updatedAt: t,
    };
    assertValid(rowSchemas(t).photo, row, 'photo');
    await db.photos.put(row);
    await db.photoBlobs.bulkPut([
      { photoId: id, variant: 'display', blob: p.display },
      { photoId: id, variant: 'thumb', blob: p.thumb },
    ]);
    return id;
  });
}

export async function setCaption(id: string, caption: string, db: AtlasDb = defaultDb) {
  const t = now();
  await db.transaction('rw', db.photos, async () => {
    const row = await db.photos.get(id);
    if (!isLive<Photo>(row) || row.caption === caption) return;
    const next = { ...row, caption, updatedAt: t };
    assertValid(rowSchemas(t).photo, next, 'photo');
    await db.photos.put(next);
  });
}

/** Sets (or with undefined, clears) the trip's cover. The photo must be one of the trip's. */
export async function setCover(
  tripId: string,
  photoId: string | undefined,
  db: AtlasDb = defaultDb,
) {
  const t = now();
  await db.transaction('rw', db.trips, db.photos, async () => {
    const trip = await db.trips.get(tripId);
    if (!isLive<Trip>(trip)) return;
    if (photoId) {
      const p = await db.photos.get(photoId);
      if (!isLive<Photo>(p) || p.tripId !== tripId) return;
    }
    const next: Trip = { ...trip, updatedAt: t };
    if (photoId) next.coverPhotoId = photoId;
    else delete next.coverPhotoId;
    await db.trips.put(next);
  });
}

/** Writes order = position in `ids`; only photos of this trip whose order changed get a new row. */
export async function reorderPhotos(
  tripId: string,
  ids: readonly string[],
  db: AtlasDb = defaultDb,
) {
  const t = now();
  await db.transaction('rw', db.photos, async () => {
    const rows = (await db.photos.where('tripId').equals(tripId).toArray()) as Photo[];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const changed = ids.flatMap((id, order) => {
      const r = byId.get(id);
      return r && r.order !== order ? [{ ...r, order, updatedAt: t }] : [];
    });
    await db.photos.bulkPut(changed);
  });
}
