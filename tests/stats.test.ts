import { describe, it, expect } from 'vitest';
import type { RegionRow, Status } from '../src/lib/db/schema';
import { SUBDIVISION_IDS, WORLD_IDS } from '../src/lib/geo/ids';
import { isKnownRegion, isRegionId, parentOf } from '../src/lib/geo/regions';
import { COUNTRIES_195 } from '../src/lib/stats/countries195';
import { countCountry, countWorld, indexStatuses } from '../src/lib/stats/status';

const r = (regionId: string, status: Status): RegionRow => ({
  regionId,
  parentId: parentOf(regionId),
  status,
  updatedAt: 1,
});

describe('countries195 (AC-M4)', () => {
  it('has 195 ids, all on the world map', () => {
    expect(COUNTRIES_195.size).toBe(195);
    for (const id of COUNTRIES_195) expect(WORLD_IDS).toContain(id);
  });
  it('includes observers and small states, excludes territories', () => {
    for (const id of ['VAT', 'PSE', 'TUV', 'NRU', 'MCO', 'SSD', 'THA', 'CHN'])
      expect(COUNTRIES_195.has(id)).toBe(true);
    for (const id of ['TWN', 'HKG', 'MAC', 'KOS', 'GRL', 'PRI', 'ESH', 'SOL', 'CYN', 'KAS'])
      expect(COUNTRIES_195.has(id)).toBe(false);
  });
});

describe('ids', () => {
  it('maps have 240 / 77 / 31 / 47 ids', () => {
    expect(WORLD_IDS).toHaveLength(240);
    expect(SUBDIVISION_IDS.THA).toHaveLength(77);
    expect(SUBDIVISION_IDS.CHN).toHaveLength(31);
    expect(SUBDIVISION_IDS.JPN).toHaveLength(47);
  });
  it('parentOf and id checks', () => {
    expect(parentOf('TH-50')).toBe('THA');
    expect(parentOf('CN-GD')).toBe('CHN');
    expect(parentOf('JP-13')).toBe('JPN');
    expect(parentOf('KR-11')).toBeNull(); // no province data for South Korea
    expect(parentOf('THA')).toBeNull();
    expect(isKnownRegion('TH-50')).toBe(true);
    expect(isKnownRegion('KR-11')).toBe(false);
    expect(isRegionId('KR-11')).toBe(true);
    for (const bad of ['th-50', 'TH50', '../x', 'TH-50"', '<svg>', 'ABCD', ''])
      expect(isRegionId(bad), bad).toBe(false);
  });
});

describe('status precedence (AC-S2)', () => {
  it('country shows max of own and subdivisions', () => {
    const idx = indexStatuses([
      r('THA', 'want'),
      r('TH-50', 'visited'),
      r('TH-10', 'visited'),
      r('TH-57', 'want'),
    ]);
    expect(idx.own('THA')).toBe('want');
    expect(idx.effective('THA')).toBe('visited');
    expect(idx.childCounts('THA')).toEqual({ none: 0, want: 1, visited: 2, lived: 0 });
    expect(indexStatuses([r('TH-10', 'lived'), r('THA', 'visited')]).effective('THA')).toBe(
      'lived',
    );
    expect(indexStatuses([r('TH-10', 'none'), r('THA', 'want')]).effective('THA')).toBe('want');
  });
  it('unknown subdivision ids are kept but never counted or coloured (§2.1)', () => {
    const idx = indexStatuses([
      r('TH-99', 'visited'),
      { regionId: 'TH-50', parentId: 'CHN', status: 'lived', updatedAt: 1 },
    ]);
    expect(idx.own('TH-99')).toBe('visited');
    expect(idx.effective('THA')).toBe('lived'); // TH-50 belongs to THA whatever parentId says
    expect(idx.effective('CHN')).toBe('none');
    expect(idx.childCounts('THA')).toEqual({ none: 0, want: 0, visited: 0, lived: 1 });
    expect(countWorld(indexStatuses([r('TH-99', 'visited')])).countries).toBe(0);
  });
  it('tombstones are ignored', () => {
    const idx = indexStatuses([{ regionId: 'JPN', updatedAt: 2, deleted: true }]);
    expect(idx.effective('JPN')).toBe('none');
  });
});

describe('counts (AC-M4)', () => {
  it('world: x/195, other territories, want separate', () => {
    const idx = indexStatuses([
      r('TH-50', 'visited'), // THA via province
      r('JPN', 'lived'),
      r('TWN', 'visited'),
      r('HKG', 'lived'),
      r('FRA', 'want'),
      r('GRL', 'want'),
      r('USA', 'none'),
      r('ZZZ', 'visited'), // unknown id: kept, not counted
    ]);
    expect(countWorld(idx)).toEqual({ countries: 2, otherTerritories: 2, want: 2 });
  });
  it('country: 77 and 31, want not in been', () => {
    const idx = indexStatuses([
      r('TH-50', 'visited'),
      r('TH-10', 'lived'),
      r('TH-57', 'want'),
      r('CN-GD', 'visited'),
    ]);
    expect(countCountry(idx, 'THA')).toEqual({ been: 2, want: 1, total: 77 });
    expect(countCountry(idx, 'CHN')).toEqual({ been: 1, want: 0, total: 31 });
    expect(countCountry(idx, 'KOR')).toEqual({ been: 0, want: 0, total: 0 });
  });
  it('country-only trip counts the country, not provinces', () => {
    const idx = indexStatuses([r('THA', 'visited')]);
    expect(countWorld(idx).countries).toBe(1);
    expect(countCountry(idx, 'THA').been).toBe(0);
  });
});
