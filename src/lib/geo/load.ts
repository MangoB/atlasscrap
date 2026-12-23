import { feature, mesh } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, FeatureCollection, MultiLineString, Geometry } from 'geojson';
import {
  geoArea,
  geoBounds,
  geoCentroid,
  geoConicEqualArea,
  geoMercator,
  type GeoPermissibleObjects,
  type GeoProjection,
} from 'd3-geo';
import { geoPatterson } from 'd3-geo-projection';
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
  // world: flat Patterson, so far-north/south places stay upright and the map fills a wide screen
  if (!entry) return geoPatterson();
  if (entry.projection === 'mercator') return geoMercator();
  const params = entry.projectionParams as {
    parallels: [number, number];
    rotate: [number, number];
  };
  return geoConicEqualArea().parallels(params.parallels).rotate(params.rotate);
}

/**
 * What a level's view is framed on: the whole country, or the registry's `fit` corners when far
 * islands would shrink the mainland (those islands get an inset or are reached by panning).
 */
export const frameOf = (entry: CountryEntry, features: RegionFeature[]): GeoPermissibleObjects =>
  entry.fit
    ? { type: 'MultiPoint', coordinates: entry.fit }
    : { type: 'FeatureCollection', features };

/**
 * The part of a region that fits a box: a region crossing the 180° line (New Zealand's Chatham
 * Islands, Alaska's Aleutians, Russia's Chukotka, Fiji) keeps only the polygons on the side of
 * its largest one, otherwise its box spans the whole world map. Other regions are unchanged.
 */
export function mainPart(f: RegionFeature): RegionFeature {
  const g = f.geometry;
  const [[w], [e]] = geoBounds(f);
  if (g.type !== 'MultiPolygon' || w <= e) return f;
  const parts = g.coordinates.map((c) => ({ type: 'Polygon' as const, coordinates: c }));
  const largest = parts.reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a));
  const east = geoCentroid(largest)[0] >= 0;
  const kept = parts.filter((p) => geoCentroid(p)[0] >= 0 === east);
  return { ...f, geometry: { type: 'MultiPolygon', coordinates: kept.map((p) => p.coordinates) } };
}
