import { describe, expect, it } from 'vitest';
import type { RegionRow, Status, Trip } from '../src/lib/db/schema';
import { parentOf } from '../src/lib/geo/regions';
import {
  NO_FILTER,
  filteredRows,
  groupByYear,
  rankCompanions,
  tripMatches,
  tripYears,
} from '../src/lib/stats/filter';
import { countCountry, countWorld, indexStatuses } from '../src/lib/stats/status';

const MARKED_2021 = new Date(2021, 5, 1).getTime();
const r = (regionId: string, status: Status, updatedAt = MARKED_2021): RegionRow => ({
  regionId,
  parentId: parentOf(regionId),
  status,
  updatedAt,
});
let n = 0;
const trip = (
  startDate: string,
  regionIds: string[],
  companions: string[] = [],
  endDate?: string,
): Trip => ({
  id: `t${++n}`,
  title: '',
  startDate,
  ...(endDate ? { endDate } : {}),
  year: Number(startDate.slice(0, 4)),
  regionIds,
  companions,
  note: '',
  createdAt: n,
  updatedAt: n,
});

describe('tripMatches', () => {
  it('overlaps the year range across a new-year trip', () => {
    const t = trip('2024-12-28', ['JPN'], [], '2025-01-03');
    expect(tripMatches(t, { years: [2025, 2025], with: null })).toBe(true);
    expect(tripMatches(t, { years: [2024, 2024], with: null })).toBe(true);
    expect(tripMatches(t, { years: [2026, 2027], with: null })).toBe(false);
  });
  it('matches companions case-insensitively; empty string = solo', () => {
    const t = trip('2024', ['JPN'], ['Mint']);
    expect(tripMatches(t, { years: null, with: 'mint' })).toBe(true);
    expect(tripMatches(t, { years: null, with: 'Ploy' })).toBe(false);
    expect(tripMatches(t, { years: null, with: '' })).toBe(false);
    expect(tripMatches(trip('2024', ['JPN']), { years: null, with: '' })).toBe(true);
  });
});

describe('filteredRows', () => {
  const rows = [
    r('TH-50', 'lived'),
    r('TH-10', 'visited'),
    r('FRA', 'visited'),
    r('ITA', 'want'),
    r('TH-20', 'none'),
  ];
  const trips = [trip('2024-03', ['TH-50', 'JPN']), trip('2023', ['TH-10', 'TH-20'], ['Ploy'])];

  it('is the identity with no filter', () => {
    expect(filteredRows(rows, trips, NO_FILTER)).toEqual(rows);
  });
  it('keeps only places of matching trips; lived stays lived; hand-set and want drop out', () => {
    const idx = indexStatuses(filteredRows(rows, trips, { years: [2024, 2024], with: null }));
    expect(idx.own('TH-50')).toBe('lived');
    expect(idx.own('JPN')).toBe('visited');
    expect(idx.own('TH-10')).toBe('none'); // other year
    expect(idx.own('FRA')).toBe('none'); // marked by hand in 2021, no trip
    expect(idx.own('ITA')).toBe('none'); // want ignores filters on the map
    expect(idx.effective('THA')).toBe('lived'); // province lifts its country
    expect(countWorld(idx)).toEqual({ countries: 2, otherTerritories: 0, want: 0 });
    expect(countCountry(idx, 'THA').been).toBe(1);
  });
  it('a place the user cleared stays cleared even if a trip names it', () => {
    const idx = indexStatuses(filteredRows(rows, trips, { years: [2023, 2023], with: null }));
    expect(idx.own('TH-10')).toBe('visited');
    expect(idx.own('TH-20')).toBe('none');
  });
  it('filters by companion', () => {
    const idx = indexStatuses(filteredRows(rows, trips, { years: null, with: 'ploy' }));
    expect(idx.own('TH-10')).toBe('visited');
    expect(idx.own('TH-50')).toBe('none');
  });
  it('keeps a lived country lived through a trip to its province', () => {
    const idx = indexStatuses(
      filteredRows([r('THA', 'lived')], [trip('2024', ['TH-10'])], {
        years: [2024, 2024],
        with: null,
      }),
    );
    expect(idx.own('THA')).toBe('lived');
    expect(idx.own('TH-10')).toBe('visited');
  });
  it('carries the photo mask, ignores tombstones, duplicates and unknown ids', () => {
    const mask = { photoId: 'p1', offsetX: 0, offsetY: 0, scale: 1 };
    const out = filteredRows(
      [
        { ...r('JPN', 'visited'), mask },
        { regionId: 'KOR', updatedAt: 2, deleted: true },
      ],
      [trip('2024', ['JPN', 'JPN', 'KOR', 'XX-99']), trip('2024', ['JPN'])],
      { years: [2024, 2024], with: null },
    );
    expect(out.filter((x) => x.regionId === 'JPN')).toEqual([
      { regionId: 'JPN', parentId: null, status: 'visited', mask, updatedAt: 0 },
    ]);
    expect(indexStatuses(out).own('KOR')).toBe('visited'); // deleted row = never set; the trip counts
    expect(countWorld(indexStatuses(out)).countries).toBe(2); // XX-99 is not on any map
  });
  it('a place marked without a trip counts in the year it was marked, not under a companion', () => {
    const in2021 = indexStatuses(filteredRows(rows, trips, { years: [2021, 2021], with: null }));
    expect(in2021.own('FRA')).toBe('visited');
    expect(in2021.own('TH-50')).toBe('none'); // it has a trip (2024): the trip decides
    const withPloy = indexStatuses(filteredRows(rows, trips, { years: null, with: 'ploy' }));
    expect(withPloy.own('FRA')).toBe('none');
    expect(tripYears(trips, rows)).toEqual([2024, 2023, 2021]);
  });
});

describe('tripYears / rankCompanions / groupByYear', () => {
  it('lists every spanned year, newest first', () => {
    expect(
      tripYears([trip('2022', ['JPN']), trip('2024-12-30', ['JPN'], [], '2025-01-02')]),
    ).toEqual([2025, 2024, 2022]);
  });
  it('ranks companions by trips, ties by name, solo apart', () => {
    const { people, solo } = rankCompanions([
      trip('2024', ['JPN'], ['Mint', 'Ploy']),
      trip('2023', ['FRA'], ['mint']),
      trip('2022', ['ITA'], ['Arm']),
      trip('2021', ['ITA']),
    ]);
    expect(people.map((p) => [p.name, p.trips])).toEqual([
      ['Mint', 2],
      ['Arm', 1],
      ['Ploy', 1],
    ]);
    expect(people[0].regionIds.sort()).toEqual(['FRA', 'JPN']);
    expect(solo).toBe(1);
  });
  it('groups by year with places new that year', () => {
    const g = groupByYear([
      trip('2023-05', ['JPN', 'FRA']),
      trip('2024', ['JPN', 'ITA']),
      trip('2024-02-01', ['KOR']),
    ]);
    expect(g.map((x) => [x.year, x.trips.length, x.newPlaces])).toEqual([
      [2024, 2, 2],
      [2023, 1, 2],
    ]);
    // a filter (here: 2024 only) does not make places seen earlier new again
    const all = [trip('2023-05', ['JPN']), trip('2024', ['JPN', 'ITA'])];
    expect(groupByYear([all[1]], all).map((x) => x.newPlaces)).toEqual([1]);
    // within a year, a partial date sorts as its earliest day: 2024-02-01 before 2024 (= 2024-01-01)
    expect(g[0].trips[0].startDate).toBe('2024-02-01');
  });
});
