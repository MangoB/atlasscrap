import { describe, expect, it } from 'vitest';
import { rankOf } from '../src/lib/stats/rank';

describe('rankOf', () => {
  it('Thai provinces follow the 77 ladder', () => {
    expect(rankOf('country', 0, 77)).toEqual({ level: 0, toNext: 1 });
    expect(rankOf('country', 1, 77)).toEqual({ level: 1, toNext: 5 });
    expect(rankOf('country', 5, 77).level).toBe(1);
    expect(rankOf('country', 6, 77).level).toBe(2);
    expect(rankOf('country', 16, 77).level).toBe(3);
    expect(rankOf('country', 31, 77).level).toBe(4);
    expect(rankOf('country', 51, 77).level).toBe(5);
    expect(rankOf('country', 76, 77)).toEqual({ level: 5, toNext: 1 });
    expect(rankOf('country', 77, 77)).toEqual({ level: 6, toNext: 0 });
  });
  it('countries follow the 195 ladder', () => {
    expect(rankOf('world', 0, 195).level).toBe(0);
    expect(rankOf('world', 1, 195)).toEqual({ level: 1, toNext: 1 });
    expect(rankOf('world', 2, 195).level).toBe(2);
    expect(rankOf('world', 6, 195).level).toBe(3);
    expect(rankOf('world', 16, 195).level).toBe(4);
    expect(rankOf('world', 36, 195).level).toBe(5);
    expect(rankOf('world', 76, 195).level).toBe(6);
    expect(rankOf('world', 194, 195).level).toBe(6);
    expect(rankOf('world', 195, 195)).toEqual({ level: 7, toNext: 0 });
  });
  it('small totals never skip a level and the top needs every place', () => {
    const levels = Array.from({ length: 32 }, (_, x) => rankOf('country', x, 31).level);
    for (let i = 1; i < levels.length; i++)
      expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
    expect(rankOf('country', 30, 31).level).toBe(5);
    expect(rankOf('country', 31, 31).level).toBe(6);
  });
  it('a tiny or empty ladder still reaches the top', () => {
    expect(rankOf('country', 3, 3)).toEqual({ level: 6, toNext: 0 });
    expect(rankOf('country', 2, 3)).toEqual({ level: 2, toNext: 1 });
    expect(rankOf('country', 0, 0)).toEqual({ level: 6, toNext: 0 });
  });
});
