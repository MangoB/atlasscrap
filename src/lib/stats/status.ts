import type { RegionRow, RegionState, Status } from '../db/schema';
import { isLive } from '../db/schema';
import { SUBDIVISION_IDS, WORLD_IDS } from '../geo/ids';
import { isKnownRegion, parentOf } from '../geo/regions';
import { COUNTRIES_195 } from './countries195';

const RANK: Record<Status, number> = { none: 0, want: 1, visited: 2, lived: 3 };

export const maxStatus = (a: Status, b: Status): Status => (RANK[a] >= RANK[b] ? a : b);

/** Lived and visited count as "been there"; want is counted separately. */
export const isBeen = (s: Status) => s === 'visited' || s === 'lived';

export interface StatusIndex {
  /** Status the user set on this region (none when never set). */
  own(id: string): Status;
  /** Shown status: for a country, the max of its own and all its subdivisions. */
  effective(id: string): Status;
  /** Subdivisions per status, to explain a derived country status ("visited from 3 provinces"). */
  childCounts(countryId: string): Record<Status, number>;
}

export function indexStatuses(rows: readonly RegionRow[]): StatusIndex {
  const own = new Map<string, Status>();
  const children = new Map<string, RegionState[]>();
  for (const row of rows) {
    if (!isLive<RegionState>(row)) continue;
    own.set(row.regionId, row.status);
    // parent from the id itself (not the stored field); ids not on the map are kept but never counted
    const parent = parentOf(row.regionId);
    if (parent && isKnownRegion(row.regionId)) {
      const list = children.get(parent) ?? [];
      list.push(row);
      children.set(parent, list);
    }
  }
  return {
    own: (id) => own.get(id) ?? 'none',
    effective(id) {
      let s = own.get(id) ?? 'none';
      for (const c of children.get(id) ?? []) s = maxStatus(s, c.status);
      return s;
    },
    childCounts(countryId) {
      const counts: Record<Status, number> = { none: 0, want: 0, visited: 0, lived: 0 };
      for (const c of children.get(countryId) ?? []) counts[c.status]++;
      return counts;
    },
  };
}

export interface WorldCounts {
  countries: number; // of COUNTRIES_195
  otherTerritories: number;
  want: number;
}

/** Counts by shown status over the current world map; ids not on the map are ignored. */
export function countWorld(index: StatusIndex): WorldCounts {
  const out = { countries: 0, otherTerritories: 0, want: 0 };
  for (const id of WORLD_IDS) {
    const s = index.effective(id);
    if (s === 'want') out.want++;
    else if (isBeen(s) && COUNTRIES_195.has(id)) out.countries++;
    else if (isBeen(s)) out.otherTerritories++;
  }
  return out;
}

export interface CountryCounts {
  been: number;
  want: number;
  total: number;
}

/** Subdivision counts for a drill-down country, e.g. 44/77. */
export function countCountry(index: StatusIndex, iso3: string): CountryCounts {
  const ids = SUBDIVISION_IDS[iso3] ?? [];
  const out = { been: 0, want: 0, total: ids.length };
  for (const id of ids) {
    const s = index.own(id);
    if (isBeen(s)) out.been++;
    else if (s === 'want') out.want++;
  }
  return out;
}
