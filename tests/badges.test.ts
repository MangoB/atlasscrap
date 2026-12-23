import { describe, expect, it } from 'vitest';
import type { RegionRow, Status, Trip } from '../src/lib/db/schema';
import { parentOf } from '../src/lib/geo/regions';
import {
  decideBadges,
  evaluateBadges,
  newlyEarned,
  tripDays,
  type BadgeData,
  type BadgeState,
} from '../src/lib/stats/badges';
import { indexStatuses } from '../src/lib/stats/status';

const r = (regionId: string, status: Status, extra = {}): RegionRow => ({
  regionId,
  parentId: parentOf(regionId),
  status,
  updatedAt: 1,
  ...extra,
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
const data = (
  rows: RegionRow[],
  trips: Trip[] = [],
  extra: Partial<BadgeData> = {},
): BadgeData => ({
  index: indexStatuses(rows),
  rows,
  trips,
  photos: 0,
  masks: 0,
  backedUp: false,
  ...extra,
});
const tierOf = (d: BadgeData, id: string) => evaluateBadges(d).find((b) => b.id === id)!;

describe('badges', () => {
  it('start locked with the first threshold as next', () => {
    const b = tierOf(data([]), 'globetrotter');
    expect(b).toMatchObject({ tier: 0, max: 3, value: 0, next: 1 });
  });
  it('tiers up with countries; provinces count their country', () => {
    const rows = ['JPN', 'KOR', 'FRA', 'ITA', 'DEU', 'ESP', 'GBR', 'USA', 'CAN', 'TH-50'].map(
      (id) => r(id, 'visited'),
    );
    expect(tierOf(data(rows), 'globetrotter')).toMatchObject({ tier: 2, value: 10, next: 30 });
    expect(tierOf(data(rows), 'siam').tier).toBe(0);
  });
  it('single badges: lived, want 10, dream come true, backup', () => {
    const wants = ['JPN', 'KOR', 'FRA', 'ITA', 'DEU', 'ESP', 'GBR', 'USA', 'CAN', 'MEX'].map((id) =>
      r(id, 'want'),
    );
    expect(tierOf(data(wants), 'dreamer').tier).toBe(1);
    expect(tierOf(data([r('TH-50', 'lived')]), 'secondHome').tier).toBe(1);
    expect(tierOf(data([r('JPN', 'visited', { autoFrom: 'want' })]), 'dreamCome').tier).toBe(1);
    expect(tierOf(data([r('JPN', 'visited', { autoFrom: 'none' })]), 'dreamCome').tier).toBe(0);
    expect(tierOf(data([], [], { backedUp: true }), 'safetyFirst').tier).toBe(1);
  });
  it('trip badges', () => {
    const trips = [
      trip('2024-01-01', ['JPN'], ['Mint'], '2024-01-07'),
      trip('2024-02', ['JPN', 'TH-50', 'TH-57', 'TH-58', 'TH-10'], ['mint']),
      trip('2024', ['JPN'], ['MINT']),
      trip('2024', ['KOR'], ['Mint']),
      trip('2024', ['KOR'], ['Mint']),
    ];
    const d = data([], trips);
    expect(tierOf(d, 'storyteller').tier).toBe(1);
    expect(tierOf(d, 'squad').tier).toBe(1);
    expect(tierOf(d, 'regular').tier).toBe(1); // JPN in 3 trips
    expect(tierOf(d, 'multiStop').tier).toBe(1);
    expect(tierOf(d, 'longHaul').tier).toBe(1); // 1-7 Jan = 7 days
    expect(tierOf(d, 'goldenYear').tier).toBe(1);
    expect(tierOf(d, 'rideOrDie')).toMatchObject({ tier: 1, secret: true }); // Mint any case ×5
  });
  it('trip length needs full dates', () => {
    expect(tripDays({ startDate: '2024-01-01', endDate: '2024-01-07' })).toBe(7);
    expect(tripDays({ startDate: '2024-01', endDate: '2024-02' })).toBeNull();
    expect(tripDays({ startDate: '2024-03-30', endDate: '2024-04-02' })).toBe(4); // across DST months
  });
  it('photo and map-photo counts', () => {
    expect(tierOf(data([], [], { photos: 100 }), 'shutterbug').tier).toBe(2);
    expect(tierOf(data([], [], { masks: 10 }), 'mapArtist').tier).toBe(1);
  });
  it('newlyEarned compares tiers with what was already shown', () => {
    const now = evaluateBadges(data([r('JPN', 'visited')], [trip('2024', ['JPN'])]));
    expect(newlyEarned(now, {}).map((b) => b.id)).toEqual(['globetrotter', 'storyteller']);
    expect(newlyEarned(now, { globetrotter: 1, storyteller: 1 })).toEqual([]);
    expect(newlyEarned(now, { globetrotter: 2 })).toHaveLength(1); // a lost tier does not toast again
  });
});

describe('decideBadges', () => {
  const b = (id: string, tier: number) => ({ id, tier }) as BadgeState;
  const list = [b('globetrotter', 1), b('siam', 0)];

  it('stays quiet on the first run but records what is there', () => {
    expect(decideBadges(list, undefined, 0, 10)).toEqual({
      announce: [],
      save: { seenAt: 10, tiers: { globetrotter: 1 }, at: {}, unseen: false },
    });
  });

  it('announces a new tier, then nothing when unchanged', () => {
    const seen = { seenAt: 5, tiers: {} };
    expect(decideBadges(list, seen, 0, 10)?.announce.map((x) => x.id)).toEqual(['globetrotter']);
    expect(decideBadges(list, { seenAt: 5, tiers: { globetrotter: 1 } }, 0, 10)).toBeUndefined();
  });

  it('keeps the unseen flag until the book is opened', () => {
    const step = decideBadges(list, { seenAt: 5, tiers: {} }, 0, 10)!;
    expect(step.save.unseen).toBe(true);
    expect(decideBadges([b('globetrotter', 2)], step.save, 0, 20)?.save.unseen).toBe(true);
    expect(decideBadges(list, undefined, 0, 10)?.save.unseen).toBe(false); // quiet: no dot
  });

  it('after an import: quiet, and seenAt moves on so the next badge is announced', () => {
    const step = decideBadges(list, { seenAt: 5, tiers: {} }, 8, 10)!;
    expect(step.announce).toEqual([]);
    expect(step.save.seenAt).toBe(10);
    const next = decideBadges([b('globetrotter', 2)], step.save, 8, 20);
    expect(next?.announce.map((x) => x.tier)).toEqual([2]);
  });

  it('notes when each tier was earned; not for the first run or an import', () => {
    const one = decideBadges(list, { seenAt: 5, tiers: {} }, 0, 10)!.save;
    expect(one.at).toEqual({ 'globetrotter.1': 10 });
    const jump = decideBadges([b('globetrotter', 3)], one, 0, 20)!.save;
    expect(jump.at).toEqual({ 'globetrotter.1': 10, 'globetrotter.2': 20, 'globetrotter.3': 20 });
    const quiet = decideBadges([b('siam', 2)], jump, 25, 30)!.save;
    expect(quiet.at).toEqual(jump.at);
  });
});
