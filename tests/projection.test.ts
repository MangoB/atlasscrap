import { readFileSync } from 'node:fs';
import { geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import { describe, expect, it } from 'vitest';
import { mainPart, makeProjection, type RegionFeature } from '../src/lib/geo/load';

const topo = JSON.parse(readFileSync('public/geo/world.topo.json', 'utf8'));
const features = (feature(topo, topo.objects.regions) as unknown as { features: RegionFeature[] })
  .features;
const path = geoPath(makeProjection().fitWidth(1000, { type: 'Sphere' }));
const width = (f: RegionFeature) => {
  const [[x0], [x1]] = path.bounds(f);
  return x1 - x0;
};
const byId = (id: string) => features.find((f) => f.properties.id === id)!;

describe('mainPart (regions across the 180° line)', () => {
  it('gives NZL, USA, RUS a box on one side of the map', () => {
    for (const id of ['NZL', 'USA', 'RUS']) {
      expect(width(byId(id))).toBeGreaterThan(500);
      expect(width(mainPart(byId(id)))).toBeLessThan(id === 'RUS' || id === 'USA' ? 450 : 60);
    }
  });
  it('keeps both main islands of New Zealand', () => {
    const g = mainPart(byId('NZL')).geometry;
    expect(g.type === 'MultiPolygon' && g.coordinates.length).toBeGreaterThanOrEqual(2);
  });
  it('leaves regions that do not cross the line untouched', () => {
    for (const id of ['THA', 'JPN', 'IDN', 'CHL', 'NOR']) expect(mainPart(byId(id))).toBe(byId(id));
  });
});

describe('mask boxes agree between the map and the photo editor', () => {
  it('fitShape uses the same box shape as the map for regions across the 180° line', async () => {
    const { fitShape } = await import('../src/lib/mask/shape');
    for (const id of ['NZL', 'USA', 'RUS', 'THA']) {
      const [[a, b], [c, d]] = path.bounds(mainPart(byId(id)));
      const { b: e } = fitShape(undefined, byId(id), 400, 0);
      const ratio = (e[1][0] - e[0][0]) / (e[1][1] - e[0][1]);
      expect(ratio).toBeCloseTo((c - a) / (d - b), 2);
    }
  });
});
