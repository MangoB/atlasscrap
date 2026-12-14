import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, MultiLineString, Geometry } from 'geojson';
import { geoConicEqualArea, geoEqualEarth, geoMercator, type GeoProjection } from 'd3-geo';
import registry from './registry.json';

export interface RegionProps {
  id: string;
  name_th: string;
  name_en: string;
}
export type RegionFeature = Feature<Geometry, RegionProps>;

export interface Level {
  features: RegionFeature[];
  borders: MultiLineString; // all inner borders as one path, drawn above the fills
  outline: MultiLineString; // outer edge (coastline / country edge)
}

export type CountryEntry = (typeof registry.countries)[number];
export const WORLD_FILE = registry.world.file;
export const countryEntry = (iso3: string | null): CountryEntry | undefined =>
  registry.countries.find((c) => c.iso3 === iso3);

const cache = new Map<string, Promise<Level>>();

/** Loads a TopoJSON level once; a failed load is forgotten so Retry can fetch again. */
export function loadLevel(file: string): Promise<Level> {
  let p = cache.get(file);
  if (!p) {
    p = fetch(`/${file}`)
      .then((r) => {
        if (!r.ok) throw new Error(`${file}: HTTP ${r.status}`);
        return r.json() as Promise<Topology<{ regions: GeometryCollection<RegionProps> }>>;
      })
      .then((topo) => {
        const obj = topo.objects.regions;
        return {
          features: (feature(topo, obj) as FeatureCollection<Geometry, RegionProps>).features,
          borders: mesh(topo, obj, (a, b) => a !== b),
          outline: mesh(topo, obj, (a, b) => a === b),
        };
      });
    p.catch(() => cache.delete(file));
    cache.set(file, p);
  }
  return p;
}

export function makeProjection(entry?: CountryEntry): GeoProjection {
  if (!entry) return geoEqualEarth();
  if (entry.projection === 'mercator') return geoMercator();
  const params = entry.projectionParams as {
    parallels: [number, number];
    rotate: [number, number];
  };
  return geoConicEqualArea().parallels(params.parallels).rotate(params.rotate);
}
