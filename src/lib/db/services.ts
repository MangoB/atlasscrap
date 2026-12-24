// All writes go through here: deletes leave tombstones, status rules live in one place.
import type { Era } from '../dates';
import { parsePartial } from '../dates';
import { isRegionId, parentOf } from '../geo/regions';
import * as v from 'valibot';
import type { ProcessedPhoto } from '../photos/process';
import { LIMITS_ROWS, rowSchemas } from './validate';
import { companionKey } from '../companions';
import { normalizeCompanions } from '../trips';
import { photosOf, toMask } from '../mask/photos';
import {
  db as defaultDb,
  isLive,
  type AtlasDb,
  type Companion,
  type Photo,
  type RegionMask,
  type RegionRow,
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
    // keep fields set elsewhere (color, Phase 2 mask); a status set by hand is never reverted
    const next = isLive<RegionState>(prev) ? { ...prev, ...row } : row;
    delete next.autoFrom;
    await db.regions.put(next);
  });
}

/**
 * Regions that no live trip names any more go back to the status they had before a trip made them
 * "visited" (Mango, 2026-12-14). A status the user set by hand has no autoFrom and stays.
 */
async function revertUnusedAuto(db: AtlasDb, regionIds: Iterable<string>, t: number) {
  for (const regionId of regionIds) {
    const row = await db.regions.get(regionId);
    if (!isLive<RegionState>(row) || !row.autoFrom || row.status !== 'visited') continue;
    const trips = await db.trips.where('regionIds').equals(regionId).toArray();
    if (trips.some((r) => isLive<Trip>(r))) continue;
    const { autoFrom, ...rest } = row;
    await db.regions.put({ ...rest, status: autoFrom, updatedAt: t });
  }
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
 * (lived never goes down). Removed regions that a trip made visited and no trip names any more go
 * back to their earlier status (see revertUnusedAuto).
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
        ? { ...row, status: 'visited', autoFrom: status, updatedAt: t }
        : {
            regionId,
            parentId: parentOf(regionId),
            status: 'visited',
            autoFrom: status,
            updatedAt: t,
          };
      await db.regions.put(next);
      changes.push({ regionId, before: status, updatedAt: t });
    }
    await revertUnusedAuto(
      db,
      [...before].filter((id) => !trip.regionIds.includes(id)),
      t,
    );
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
      const next: RegionState = { ...row, status: c.before, updatedAt: t };
      delete next.autoFrom;
      await db.regions.put(next);
    }
  });
}

/**
 * Deletes a trip and its photos (tombstones + blobs). Its places that a trip (not the user) made
 * "visited" and that no other trip names go back to their earlier status.
 */
export async function deleteTrip(id: string, db: AtlasDb = defaultDb) {
  const t = now();
  await db.transaction('rw', db.trips, db.regions, db.photos, db.photoBlobs, async () => {
    const prev = await db.trips.get(id);
    const photoIds = (await db.photos.where('tripId').equals(id).primaryKeys()) as string[];
    await db.photos.bulkPut(
      photoIds.map((pid) => ({ id: pid, updatedAt: t, deleted: true as const })),
    );
    await deleteBlobs(db, photoIds);
    await clearMasksOf(db, photoIds, t);
    await db.trips.put({ id, updatedAt: t, deleted: true });
    if (isLive<Trip>(prev)) await revertUnusedAuto(db, prev.regionIds, t);
  });
}

/**
 * Deletes one photo. If it was its trip's cover, the cover falls back to the first photo; places
 * that showed it on the map go back to their colour (or to the rest of their collage).
 */
export async function deletePhoto(id: string, db: AtlasDb = defaultDb) {
  const t = now();
  await db.transaction('rw', db.trips, db.regions, db.photos, db.photoBlobs, async () => {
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
    await clearMasksOf(db, [id], t);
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

/** Sets how a companion looks everywhere they are named. */
export async function setCompanion(
  name: string,
  look: Pick<Companion, 'color' | 'avatar'>,
  db: AtlasDb = defaultDb,
) {
  const t = now();
  const row: Companion = {
    key: companionKey(name),
    color: look.color,
    ...(look.avatar ? { avatar: look.avatar } : {}),
    updatedAt: t,
  };
  assertValid(rowSchemas(t).companion, row, 'companion');
  await db.transaction('rw', db.companions, async () => {
    if (
      !(await db.companions.get(row.key)) &&
      (await db.companions.count()) >= LIMITS_ROWS.companions
    )
      throw new Error('too many companions');
    await db.companions.put(row);
  });
}

/**
 * Forgets the photo and colour of people no trip names any more. Run when the app starts, not on every
 * edit: a name taken out by mistake and typed again gets its look back. A look set in the last day
 * stays: its trip may be a new one, still open in another tab and not saved yet.
 */
export async function pruneCompanions(db: AtlasDb = defaultDb) {
  await db.transaction('rw', db.companions, db.trips, async () => {
    if (!(await db.companions.count())) return;
    const names = (await db.trips.orderBy('companions').uniqueKeys()) as string[];
    const named = new Set(names.map(companionKey));
    const day = now() - 86_400_000;
    await db.companions.filter((c) => c.updatedAt < day && !named.has(c.key)).delete();
  });
}

// Device-only settings
export async function getEra(db: AtlasDb = defaultDb): Promise<Era> {
  const v = (await db.settings.get('eraDisplay'))?.value;
  return v === 'be' ? 'be' : 'ce'; // ค.ศ. by default (Mango, 2026-12-14)
}

export async function setEra(era: Era, db: AtlasDb = defaultDb) {
  await db.settings.put({ key: 'eraDisplay', value: era });
}

/** Map display: status colours, photos only, or photos where there is one and colours elsewhere. */
export type MapDisplay = 'color' | 'photo' | 'both';
export async function getMapDisplay(db: AtlasDb = defaultDb): Promise<MapDisplay> {
  const v = (await db.settings.get('mapDisplay'))?.value;
  return v === 'color' || v === 'photo' ? v : 'both';
}
export async function setMapDisplay(mode: MapDisplay, db: AtlasDb = defaultDb) {
  await db.settings.put({ key: 'mapDisplay', value: mode });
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
    const order = siblings.reduce((m, s) => Math.max(m, s.order + 1), 0);
    await putPhoto(db, id, tripId, p, order, t);
    return id;
  });
}

async function putPhoto(
  db: AtlasDb,
  id: string,
  tripId: string | undefined,
  p: ProcessedPhoto,
  order: number,
  t: number,
) {
  const row: Photo = {
    id,
    ...(tripId ? { tripId } : {}),
    caption: '',
    ...(p.takenAt ? { takenAt: p.takenAt } : {}),
    ...(p.takenOffset ? { takenOffset: p.takenOffset } : {}),
    width: p.width,
    height: p.height,
    mime: p.mime,
    bytes: p.display.size + p.thumb.size,
    sha256: p.sha256,
    order,
    createdAt: t,
    updatedAt: t,
  };
  assertValid(rowSchemas(t).photo, row, 'photo');
  await db.photos.put(row);
  await db.photoBlobs.bulkPut([
    { photoId: id, variant: 'display', blob: p.display },
    { photoId: id, variant: 'thumb', blob: p.thumb },
  ]);
}

// ---- photos on the map (Phase 2) ----

/** Thrown when the photo chosen for a place was deleted meanwhile (e.g. in another tab). */
export class PhotoGoneError extends Error {}

/**
 * Stores a photo uploaded for a place only (no trip). The same original file already stored
 * anywhere is reused instead of kept twice. Returns the photo id to pass to setMask.
 */
export async function addRegionPhoto(p: ProcessedPhoto, db: AtlasDb = defaultDb) {
  const t = now();
  return db.transaction('rw', db.photos, db.photoBlobs, async () => {
    const same = (await db.photos.where('sha256').equals(p.sha256).toArray()).find((r) =>
      isLive<Photo>(r),
    );
    if (same) return same.id;
    const total = await db.photos.filter((r) => !('deleted' in r)).count();
    if (total >= LIMITS_ROWS.photos) throw new PhotoLimitError();
    const id = crypto.randomUUID();
    await putPhoto(db, id, undefined, p, 0, t);
    return id;
  });
}

/**
 * Shows a photo, or a collage, inside a place's shape. Status (and autoFrom) never change; a place without a row
 * gets one with status 'none'. Returns the mask it replaced (undoable only if `dropped` is false:
 * a replaced photo that belonged to places only and is shown nowhere else is deleted, so ask first).
 */
export async function setMask(
  regionId: string,
  mask: RegionMask,
  db: AtlasDb = defaultDb,
): Promise<{ before: RegionMask | undefined; dropped: boolean }> {
  if (!isRegionId(regionId)) throw new Error(`bad region id ${regionId}`);
  const t = now();
  return db.transaction('rw', db.regions, db.photos, db.photoBlobs, async () => {
    const photos = photosOf(mask);
    for (const p of photos)
      if (!isLive<Photo>(await db.photos.get(p.photoId))) throw new PhotoGoneError();
    const prev = await db.regions.get(regionId);
    // explicit fields only: nothing else from the caller reaches the database
    const m = toMask(
      photos.map((p) => ({
        photoId: p.photoId,
        offsetX: p.offsetX + 0, // + 0: -0 is stored as 0
        offsetY: p.offsetY + 0,
        scale: p.scale,
        ...(p.rotation ? { rotation: p.rotation } : {}),
      })),
      mask.collage?.layout,
    )!;
    const next: RegionState = isLive<RegionState>(prev)
      ? { ...prev, mask: m, updatedAt: t }
      : { regionId, parentId: parentOf(regionId), status: 'none', mask: m, updatedAt: t };
    // a bad value here would make every later backup fail, so it never gets stored
    assertValid(rowSchemas(t).region, next, 'region');
    await db.regions.put(next);
    const before = isLive<RegionState>(prev) ? prev.mask : undefined;
    const dropped = !!before && (await dropUnusedPlacePhotos(db, idsOf(before), t)) > 0;
    return { before, dropped };
  });
}

/** The editor was cancelled after uploading: a place photo that nothing shows is deleted again. */
export async function discardRegionPhoto(photoId: string, db: AtlasDb = defaultDb) {
  const t = now();
  await db.transaction('rw', db.regions, db.photos, db.photoBlobs, () =>
    dropUnusedPlacePhotos(db, [photoId], t),
  );
}

/** Removes a place's photo from the map; a photo uploaded only for places is deleted once unused. */
export async function clearMask(
  regionId: string,
  db: AtlasDb = defaultDb,
): Promise<RegionMask | undefined> {
  const t = now();
  return db.transaction('rw', db.regions, db.photos, db.photoBlobs, async () => {
    const row = await db.regions.get(regionId);
    if (!isLive<RegionState>(row) || !row.mask) return undefined;
    const next: RegionState = { ...row, updatedAt: t };
    delete next.mask;
    await db.regions.put(next);
    await dropUnusedPlacePhotos(db, idsOf(row.mask), t);
    return row.mask;
  });
}

const idsOf = (mask: RegionMask) => [...new Set(photosOf(mask).map((p) => p.photoId))];
const showsAny = (r: RegionRow, ids: ReadonlySet<string>) =>
  isLive<RegionState>(r) && !!r.mask && photosOf(r.mask).some((p) => ids.has(p.photoId));

/** How many places show one of these photos (for the delete-trip question). */
export async function countMasksOf(photoIds: readonly string[], db: AtlasDb = defaultDb) {
  const ids = new Set(photoIds);
  // shortcut: full scan of regions (≤ 5,000 rows); add an index on mask.photoId if it gets slow
  return db.regions.filter((r) => showsAny(r, ids)).count();
}

async function clearMasksOf(db: AtlasDb, photoIds: readonly string[], t: number) {
  if (!photoIds.length) return;
  const ids = new Set(photoIds);
  const rows = (await db.regions.filter((r) => showsAny(r, ids)).toArray()) as RegionState[];
  await db.regions.bulkPut(
    rows.map((r) => {
      const next: RegionState = { ...r, updatedAt: t };
      // the other photos of a collage stay and move up
      const mask = toMask(
        photosOf(r.mask!).filter((p) => !ids.has(p.photoId)),
        r.mask!.collage?.layout,
      );
      if (mask) next.mask = mask;
      else delete next.mask;
      return next;
    }),
  );
}

/** Deletes photos that belong to no trip and that no place shows any more; returns how many. */
async function dropUnusedPlacePhotos(db: AtlasDb, photoIds: readonly string[], t: number) {
  let n = 0;
  for (const id of photoIds) {
    const photo = await db.photos.get(id);
    if (!isLive<Photo>(photo) || photo.tripId) continue;
    if (await countMasksOf([id], db)) continue;
    await db.photos.put({ id, updatedAt: t, deleted: true });
    await deleteBlobs(db, [id]);
    n++;
  }
  return n;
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
