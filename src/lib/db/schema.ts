import Dexie, { type EntityTable, type Table } from 'dexie';

export type Status = 'none' | 'visited' | 'lived' | 'want';

/** A deleted row keeps only its key and updatedAt, so it drops out of every other index. */
export type Tombstone<K extends string> = { [P in K]: string } & {
  updatedAt: number;
  deleted: true;
};

export interface RegionState {
  regionId: string; // 'TH-50' or 'THA'
  parentId: string | null; // 'THA' for a province, null for a country
  status: Status; // 'none' = cleared by the user (differs from never set)
  autoFrom?: 'none' | 'want'; // set: a trip made it "visited"; the status to go back to when no trip has it
  color?: string;
  mask?: RegionMask; // Phase 2
  updatedAt: number;
}

/** One photo in a place's shape; the numbers are explained in lib/mask/math.ts. */
export interface RegionPhoto {
  photoId: string;
  offsetX: number;
  offsetY: number;
  scale: number;
  rotation?: number;
}

export type CollageLayout = 'cols' | 'rows' | 'grid';

/** The first photo, plus up to three more (Phase 5). Read and built with lib/mask/photos.ts. */
export interface RegionMask extends RegionPhoto {
  collage?: { layout: CollageLayout; more: RegionPhoto[] };
}

export interface Trip {
  id: string;
  title: string; // '' = show a generated title
  startDate: string; // 'YYYY' | 'YYYY-MM' | 'YYYY-MM-DD', always CE
  endDate?: string;
  year: number; // from startDate, for the index
  regionIds: string[];
  companions: string[];
  note: string;
  coverPhotoId?: string; // unset = first photo by order
  createdAt: number;
  updatedAt: number;
}

export interface Photo {
  id: string;
  tripId?: string; // optional: Phase 2 photos can belong to a region only
  caption: string;
  takenAt?: string; // "YYYY:MM:DD hh:mm:ss" camera local time
  takenOffset?: string; // "+07:00"
  width: number;
  height: number;
  mime: 'image/webp' | 'image/jpeg';
  bytes: number;
  sha256: string; // of the original file, for duplicate detection
  order: number;
  createdAt: number;
  updatedAt: number;
}

export type CompanionColor =
  'pink' | 'orange' | 'yellow' | 'green' | 'mint' | 'blue' | 'purple' | 'gray';

/**
 * How a companion looks (Phase 5). Trips keep plain names; the key is companionKey(name). It lives as
 * long as a trip names them (pruneCompanions), so there are no tombstones.
 */
export interface Companion {
  key: string;
  color: CompanionColor;
  avatar?: string; // small data URL, made and checked in lib/photos/avatar.ts
  updatedAt: number;
}

export type RegionRow = RegionState | Tombstone<'regionId'>;
export type TripRow = Trip | Tombstone<'id'>;
export type PhotoRow = Photo | Tombstone<'id'>;

export type Variant = 'display' | 'thumb';

export interface PhotoBlob {
  photoId: string;
  variant: Variant;
  blob: Blob;
}

/** Device-only values (not in backups). */
export interface Setting {
  key: string;
  value: unknown;
}

export const isLive = <T extends object>(row: T | { deleted: true } | undefined): row is T =>
  !!row && !('deleted' in row && row.deleted);

export type AtlasDb = Dexie & {
  // Table (not EntityTable): Dexie's InsertType does not handle the row | tombstone unions
  regions: Table<RegionRow, string>;
  trips: Table<TripRow, string>;
  photos: Table<PhotoRow, string>;
  photoBlobs: Table<PhotoBlob, [string, Variant]>;
  companions: Table<Companion, string>;
  settings: EntityTable<Setting, 'key'>;
  importStaging: Table<PhotoBlob, [string, Variant]>;
};

/** Released versions are frozen: a later change adds the next db.version(n). */
export function openDb(name = 'atlasscrap'): AtlasDb {
  const db = new Dexie(name) as AtlasDb;
  db.version(1).stores({
    regions: 'regionId, parentId, status, updatedAt',
    trips: 'id, year, startDate, *regionIds, *companions, updatedAt',
    photos: 'id, tripId, sha256, updatedAt',
    photoBlobs: '[photoId+variant]',
    settings: 'key',
    importStaging: '[photoId+variant]',
  });
  db.version(2).stores({ companions: 'key, updatedAt' }); // Phase 5: a new, empty table
  return db;
}

export const db = openDb();
