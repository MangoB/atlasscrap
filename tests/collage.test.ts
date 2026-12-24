import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { feature } from 'topojson-client';
import { countryEntry, type RegionFeature } from '../src/lib/geo/load';
import { pieces, type Rings } from '../src/lib/mask/collage';
import { photosOf, toMask } from '../src/lib/mask/photos';
import { fitShape } from '../src/lib/mask/shape';

const area = (rings: Rings) =>
  Math.abs(
    rings.reduce(
      (s, r) =>
        s +
        r.reduce(
          (n, p, i) => n + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1],
          0,
        ),
      0,
    ) / 2,
  );
const parse = (d: string): Rings =>
  d
    .split('Z')
    .filter(Boolean)
    .map((r) =>
      r
        .slice(1)
        .split('L')
        .map((p) => p.split(',').map(Number) as [number, number]),
    );

const level = (file: string) => {
  const topo = JSON.parse(readFileSync(`public/${file}`, 'utf8'));
  return (feature(topo, topo.objects.regions) as unknown as { features: RegionFeature[] }).features;
};

describe('collage pieces', () => {
  it('cuts a square as named', () => {
    const square: Rings = [
      [
        [0, 0],
        [100, 0],
        [100, 100],
        [0, 100],
      ],
    ];
    const cols = pieces(square, 'cols', 2);
    expect(cols[0].b[0]).toEqual([0, 0]);
    expect(cols[0].b[1][0]).toBeCloseTo(49.25);
    expect(cols[1].b[0][0]).toBeCloseTo(50.75);
    expect(pieces(square, 'rows', 3).map((p) => Math.round(p.b[0][1]))).toEqual([0, 34, 68]);
    expect(pieces(square, 'grid', 4)).toHaveLength(4);
    const [big, ...small] = pieces(square, 'grid', 3).map((p) => area(parse(p.d)));
    expect(big / small[0]).toBeCloseTo(2, 1);
  });

  it('every province and country gives each photo a real share, in every layout', () => {
    const levels = [undefined, 'THA', 'CHN', 'JPN'].map((c) => [
      countryEntry(c ?? null),
      level(countryEntry(c ?? null)?.file ?? 'geo/world.topo.json'),
    ]) as [ReturnType<typeof countryEntry>, RegionFeature[]][];
    for (const [entry, features] of levels)
      for (const f of features) {
        const s = fitShape(entry, f, 480, 28);
        const whole = area(s.rings);
        for (const layout of ['cols', 'rows', 'grid'] as const)
          for (const n of [2, 3, 4]) {
            const parts = pieces(s.rings, layout, n);
            const shares = parts.map((p) => area(parse(p.d)) / whole);
            const min = Math.min(...shares);
            if (!(parts.length === n && min > 0.15))
              throw new Error(
                `${f.properties.id} ${layout} ${n}: ${shares.map((x) => x.toFixed(3))}`,
              );
            for (const p of parts) {
              expect(p.b[0][0]).toBeGreaterThanOrEqual(s.b[0][0] - 1e-6);
              expect(p.b[1][1]).toBeLessThanOrEqual(s.b[1][1] + 1e-6);
            }
          }
      }
  }, 60_000);
});

describe('photo lists', () => {
  const p = (photoId: string) => ({ photoId, offsetX: 0, offsetY: 0, scale: 1 });
  it('one photo is stored as before; more go into the collage; round trip', () => {
    expect(toMask([])).toBeUndefined();
    expect(toMask([p('a')], 'rows')).toEqual(p('a'));
    const three = toMask([p('a'), p('b'), p('c')], 'rows')!;
    expect(three).toEqual({ ...p('a'), collage: { layout: 'rows', more: [p('b'), p('c')] } });
    expect(photosOf(three)).toEqual([p('a'), p('b'), p('c')]);
  });
});
