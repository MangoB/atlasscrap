// Year / companion filter shared by the map and the stats page (docs/PHASE3.md §2.3).
// A filtered view is built as synthetic region rows, so indexStatuses/countWorld/countCountry
// give the same numbers on the map and the dashboard by construction.
import type { RegionRow, RegionState, Trip } from '../db/schema';
import { isLive } from '../db/schema';
import { parentOf } from '../geo/regions';
import { compareTrips } from '../trips';
import { isBeen } from './status';

export interface TripFilter {
  years: readonly [number, number] | null; // inclusive CE range; null = all years
  /** Companion name (any case), '' = trips without companions, null = anyone. */
  with: string | null;
}

export const NO_FILTER: TripFilter = { years: null, with: null };
export const isFiltered = (f: TripFilter) => f.years !== null || f.with !== null;

const yearOf = (date: string) => Number(date.slice(0, 4));

/** Years the trip spans, from its start to its end (or start) year. */
export const tripSpan = (t: Pick<Trip, 'startDate' | 'endDate'>): [number, number] => [
  yearOf(t.startDate),
  yearOf(t.endDate ?? t.startDate),
];

const key = (name: string) => name.toLocaleLowerCase();

export function tripMatches(t: Trip, f: TripFilter): boolean {
  if (f.years) {
    const [a, b] = tripSpan(t);
    if (b < f.years[0] || a > f.years[1]) return false;
  }
  if (f.with === '') return t.companions.length === 0;
  if (f.with !== null) return t.companions.some((c) => key(c) === key(f.with!));
  return true;
}

/**
 * Region rows as seen through the filter: a place is "been" through a matching trip (it keeps
 * "lived" when the user set lived). A place marked visited/lived without any trip counts in the
 * year it was marked (Mango, 20 Dec 2026), and only when no companion is chosen. Want is left out.
 * With no filter the rows are returned unchanged.
 */
export function filteredRows(
  rows: readonly RegionRow[],
  trips: readonly Trip[],
  f: TripFilter,
): RegionRow[] {
  if (!isFiltered(f)) return [...rows];
  const own = new Map<string, RegionState>();
  for (const r of rows) if (isLive<RegionState>(r)) own.set(r.regionId, r);
  const out = new Map<string, RegionState>();
  for (const t of trips) {
    if (!tripMatches(t, f)) continue;
    for (const id of t.regionIds) {
      const mine = own.get(id);
      if (mine?.status === 'none' || out.has(id)) continue; // cleared by the user stays cleared
      out.set(id, {
        regionId: id,
        parentId: parentOf(id),
        status: mine?.status === 'lived' ? 'lived' : 'visited',
        ...(mine?.mask ? { mask: mine.mask } : {}),
        updatedAt: 0,
      });
    }
  }
  // marked by hand, no trip at all: its date is when it was marked
  // shortcut: updatedAt also moves when a photo is set later; a markedAt field would need schema v2
  if (f.with === null) {
    const named = new Set(trips.flatMap((t) => t.regionIds));
    for (const r of own.values()) {
      if (!isBeen(r.status) || named.has(r.regionId) || out.has(r.regionId)) continue;
      const y = markedYear(r);
      if (!f.years || (y >= f.years[0] && y <= f.years[1]))
        out.set(r.regionId, { ...r, updatedAt: 0 });
    }
  }
  // a country the user set as lived stays lived when a matching trip went to one of its provinces
  const lifted = new Set([...out.values()].map((r) => r.parentId));
  for (const r of own.values())
    if (r.status === 'lived' && !out.has(r.regionId) && lifted.has(r.regionId))
      out.set(r.regionId, { ...r, updatedAt: 0 });
  return [...out.values()];
}

/** The (local) year a place without trips was marked. */
export const markedYear = (r: RegionState) => new Date(r.updatedAt).getFullYear();

/** Years to filter by: years with trips, and years places without trips were marked; newest first. */
export function tripYears(trips: readonly Trip[], rows: readonly RegionRow[] = []): number[] {
  const years = new Set<number>();
  for (const t of trips) {
    const [a, b] = tripSpan(t);
    for (let y = a; y <= b; y++) years.add(y);
  }
  const named = new Set(trips.flatMap((t) => t.regionIds));
  for (const r of rows)
    if (isLive<RegionState>(r) && isBeen(r.status) && !named.has(r.regionId))
      years.add(markedYear(r));
  return [...years].sort((a, b) => b - a);
}

export interface CompanionStat {
  name: string; // spelling from the newest trip
  trips: number;
  regionIds: string[];
}

/** Companions by trip count (ties by name); solo trips are counted apart. */
export function rankCompanions(trips: readonly Trip[]): { people: CompanionStat[]; solo: number } {
  const byKey = new Map<string, CompanionStat & { places: Set<string> }>();
  let solo = 0;
  for (const t of [...trips].sort(compareTrips)) {
    if (!t.companions.length) solo++;
    for (const c of t.companions) {
      const s = byKey.get(key(c)) ?? { name: c, trips: 0, regionIds: [], places: new Set() };
      s.trips++;
      for (const id of t.regionIds) s.places.add(id);
      byKey.set(key(c), s);
    }
  }
  const people = [...byKey.values()]
    .map(({ places, ...s }) => ({ ...s, regionIds: [...places] }))
    .sort((a, b) => b.trips - a.trips || a.name.localeCompare(b.name));
  return { people, solo };
}

export interface YearGroup {
  year: number;
  trips: Trip[];
  /** Places whose first trip ever is in this year. */
  newPlaces: number;
}

/**
 * Trips grouped by start year, newest first; within a year, newest first (compareTrips).
 * "New" places are judged against all trips, so a filter does not make old places new again.
 */
export function groupByYear(trips: readonly Trip[], all: readonly Trip[] = trips): YearGroup[] {
  const sorted = [...trips].sort(compareTrips);
  const firstYear = new Map<string, number>();
  for (const t of [...all].sort(compareTrips).toReversed())
    for (const id of t.regionIds) if (!firstYear.has(id)) firstYear.set(id, t.year);
  const groups = new Map<number, YearGroup>();
  for (const t of sorted) {
    const g = groups.get(t.year) ?? { year: t.year, trips: [], newPlaces: 0 };
    g.trips.push(t);
    groups.set(t.year, g);
  }
  for (const y of firstYear.values()) {
    const g = groups.get(y);
    if (g) g.newPlaces++;
  }
  return [...groups.values()];
}
