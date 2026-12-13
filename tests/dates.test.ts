import { describe, it, expect } from 'vitest';
import {
  checkTripDates,
  displayYear,
  earliest,
  latest,
  localToday,
  parsePartial,
  toCeYear,
} from '../src/lib/dates';
import { compareTrips, defaultTitle, normalizeCompanions, splitCompanions } from '../src/lib/trips';

describe('partial dates (AC-T3)', () => {
  it('parses the three precisions', () => {
    expect(parsePartial('2019')).toEqual({ year: 2019, month: undefined, day: undefined });
    expect(parsePartial('2019-05')).toEqual({ year: 2019, month: 5, day: undefined });
    expect(parsePartial('2019-05-20')).toEqual({ year: 2019, month: 5, day: 20 });
  });
  it.each([
    '19',
    '2019-5',
    '2019-13',
    '2019-02-29',
    '2019-00',
    '2019-05-32',
    '2019/05',
    ' 2019',
    '',
  ])('rejects %j', (s) => expect(parsePartial(s)).toBeUndefined());
  it('accepts leap day', () => expect(parsePartial('2020-02-29')).toBeDefined());
  it('earliest and latest bounds', () => {
    expect(earliest('2019')).toBe('2019-01-01');
    expect(latest('2019')).toBe('2019-12-31');
    expect(latest('2019-02')).toBe('2019-02-28');
    expect(latest('2020-02')).toBe('2020-02-29');
    expect(latest('2019-02-03')).toBe('2019-02-03');
  });
  it('end not before start, allowing partial overlap', () => {
    const today = '2026-12-13';
    expect(checkTripDates('2019-05-20', '2019-05', today)).toBeUndefined();
    expect(checkTripDates('2019-05-20', '2019-05-19', today)).toBe('end-before-start');
    expect(checkTripDates('2019', '2018-12', today)).toBe('end-before-start');
    expect(checkTripDates('2019-05', '2019-05-01', today)).toBeUndefined();
    expect(checkTripDates('2019', undefined, today)).toBeUndefined();
    expect(checkTripDates('2019', '', today)).toBeUndefined();
    expect(checkTripDates('2019', '2019-13', today)).toBe('end-invalid');
    expect(checkTripDates('2019', '2563', today)).toBe('end-future');
    expect(checkTripDates('2026-12-01', '2026-12', today)).toBeUndefined(); // partial end overlapping today
  });
  it('no future trips (local date)', () => {
    expect(checkTripDates('2026-12-13', undefined, '2026-12-13')).toBeUndefined();
    expect(checkTripDates('2026-12-14', undefined, '2026-12-13')).toBe('start-future');
    expect(checkTripDates('2026', undefined, '2026-12-13')).toBeUndefined();
    expect(checkTripDates('2027', undefined, '2026-12-13')).toBe('start-future');
    expect(checkTripDates('1899', undefined, '2026-12-13')).toBe('start-too-old');
    expect(checkTripDates('nope', undefined, '2026-12-13')).toBe('start-invalid');
  });
  it('localToday uses local calendar fields', () => {
    expect(localToday(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
  it('BE input is stored as CE and shown as BE only in Thai', () => {
    expect(toCeYear(2562, 'be')).toBe(2019);
    expect(toCeYear(2019, 'ce')).toBe(2019);
    expect(displayYear(2019, 'th', 'be')).toBe(2562);
    expect(displayYear(2019, 'th', 'ce')).toBe(2019);
    expect(displayYear(2019, 'en', 'be')).toBe(2019);
  });
});

describe('trips (AC-T4, AC-T6)', () => {
  it('normalizes companions', () => {
    expect(normalizeCompanions(['  Mai ', 'mai', 'MAI', '', '  ', 'Ploy  Ch', 'ploy ch'])).toEqual([
      'Mai',
      'Ploy Ch',
    ]);
    expect(normalizeCompanions(['x'.repeat(100)])[0]).toHaveLength(80);
    expect(normalizeCompanions(['a'.repeat(79) + '😀'])[0]).toBe('a'.repeat(79) + '😀'); // emoji not split
    expect(normalizeCompanions(Array.from({ length: 60 }, (_, i) => `p${i}`))).toHaveLength(50);
    expect(splitCompanions('Mai, Ploy,Ton')).toEqual(['Mai', ' Ploy', 'Ton']);
  });
  it('sorts newest first, partial = earliest day, ties by createdAt', () => {
    const trips = [
      { id: 'a', startDate: '2019', createdAt: 1 },
      { id: 'b', startDate: '2019-01-01', createdAt: 2 },
      { id: 'c', startDate: '2019-06', createdAt: 3 },
      { id: 'd', startDate: '2020-01-01', createdAt: 0 },
    ];
    expect(trips.toSorted(compareTrips).map((t) => t.id)).toEqual(['d', 'c', 'b', 'a']);
  });
  it('default title', () => {
    expect(defaultTitle(['เชียงใหม่', 'ลำปาง'], 2562)).toBe('เชียงใหม่, ลำปาง · 2562');
    expect(defaultTitle(['a', 'b', 'c', 'd', 'e'], 2019)).toBe('a, b, c +2 · 2019');
  });
});
