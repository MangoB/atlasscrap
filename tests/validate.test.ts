import { describe, expect, it } from 'vitest';
import * as v from 'valibot';
import { rowSchemas } from '../src/lib/db/validate';

const NOW = 1_700_000_000_000;
const S = rowSchemas(NOW);
const ID = '0b7c7a8e-1f2d-4c3b-9a8e-123456789abc';
const trip = {
  id: ID,
  title: 'x',
  startDate: '2019-05',
  year: 2019,
  regionIds: ['TH-50', 'JPN'],
  companions: ['Mai'],
  note: '',
  createdAt: 1,
  updatedAt: NOW,
};
const photo = {
  id: ID,
  tripId: ID,
  caption: '',
  takenAt: '2024:03:10 14:23:45',
  takenOffset: '+07:00',
  width: 2048,
  height: 1536,
  mime: 'image/webp',
  bytes: 1000,
  sha256: 'a'.repeat(64),
  order: 0,
  createdAt: 1,
  updatedAt: 1,
};
const region = { regionId: 'TH-50', parentId: 'THA', status: 'visited', updatedAt: 1 };
const ok = (schema: v.GenericSchema, value: unknown) => v.safeParse(schema, value).success;

describe('backup row validation (R3)', () => {
  it('accepts valid rows and tombstones', () => {
    const other = ID.replace(/.$/, ID.endsWith('0') ? '1' : '0');
    expect(ok(S.trips, [trip, { id: other, updatedAt: 1, deleted: true }])).toBe(true);
    expect(ok(S.photos, [photo, { id: other, updatedAt: 1, deleted: true }])).toBe(true);
    expect(ok(S.trips, [trip, { id: ID, updatedAt: 1, deleted: true }])).toBe(false); // same key twice
    expect(ok(S.regions, [region, { regionId: 'XYZ', updatedAt: 1, deleted: true }])).toBe(true);
  });

  it('rejects unknown keys, including __proto__ from JSON.parse', () => {
    expect(ok(S.trips, [{ ...trip, extra: 1 }])).toBe(false);
    const polluted = JSON.parse(
      `[${JSON.stringify(trip).slice(0, -1)},"__proto__":{"admin":true}}]`,
    );
    expect(ok(S.trips, polluted)).toBe(false);
    expect(ok(S.trips, [{ id: ID, updatedAt: 1, deleted: true, title: 'leak' }])).toBe(false);
  });

  it.each([
    ['future updatedAt', { updatedAt: NOW + 86_400_001 }],
    ['negative createdAt', { createdAt: -1 }],
    ['float time', { updatedAt: 1.5 }],
    ['bad id', { id: 'not-a-uuid' }],
    ['bad start date', { startDate: '2019-13' }],
    ['bad region id', { regionIds: ['../x'] }],
    ['markup region id', { regionIds: ['<svg onload=x>'] }],
    ['title too long', { title: 'x'.repeat(201) }],
    ['note too long', { note: 'x'.repeat(20_001) }],
    ['too many regions', { regionIds: Array(501).fill('JPN') }],
    ['too many companions', { companions: Array(51).fill('a') }],
    ['long companion', { companions: ['x'.repeat(81)] }],
    ['NaN year', { year: NaN }],
    ['string time', { updatedAt: '1' }],
  ])('rejects trip with %s', (_, patch) =>
    expect(ok(S.trips, [{ ...trip, ...patch }])).toBe(false),
  );

  it.each([
    ['svg mime', { mime: 'image/svg+xml' }],
    ['oversize', { width: 4096 }],
    ['big bytes', { bytes: 9 * 1024 * 1024 }],
    ['bad sha', { sha256: 'xyz' }],
    ['bad takenAt', { takenAt: '<b>' }],
    ['long caption', { caption: 'x'.repeat(2001) }],
  ])('rejects photo with %s', (_, patch) =>
    expect(ok(S.photos, [{ ...photo, ...patch }])).toBe(false),
  );

  it('rejects bad region rows', () => {
    expect(ok(S.regions, [{ ...region, status: 'gone' }])).toBe(false);
    expect(ok(S.regions, [{ ...region, color: 'red;}' }])).toBe(false);
    expect(ok(S.regions, [{ ...region, parentId: 'tha' }])).toBe(false);
  });

  it('cross-checks trip and region fields', () => {
    const bad = [
      { year: 2020 }, // does not match startDate
      { startDate: '0000-02-28', year: 0 },
      { endDate: '2019-04' }, // before start
      { startDate: '2030', year: 2030 }, // future
      { createdAt: NOW, updatedAt: 1 },
      { regionIds: ['THA', 'THA'] },
      { regionIds: [] }, // a trip always has a place (AC-T1)
      { companions: ['Mai', 'mai'] },
      { companions: [' '] },
    ];
    for (const patch of bad)
      expect(ok(S.trips, [{ ...trip, ...patch }]), JSON.stringify(patch)).toBe(false);
    expect(ok(S.trips, [{ ...trip, companions: ['😀'.repeat(80)] }])).toBe(true);
  });

  it('works parentId out from the id, so rows from before a country had provinces stay valid', () => {
    const parent = (row: object) => {
      const r = v.safeParse(S.regions, [{ ...region, ...row }]);
      return r.success && (r.output[0] as { parentId: string | null }).parentId;
    };
    expect(parent({ regionId: 'JP-13', parentId: null })).toBe('JPN');
    expect(parent({ regionId: 'JPN', parentId: 'THA' })).toBeNull();
    expect(parent({ regionId: 'KR-11', parentId: null })).toBeNull(); // no province map yet
  });

  it('caps row counts', () => {
    expect(ok(S.regions, Array(5_001).fill(region))).toBe(false);
  });
});
