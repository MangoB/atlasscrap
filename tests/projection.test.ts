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
