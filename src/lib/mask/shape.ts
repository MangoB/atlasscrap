import { geoPath } from 'd3-geo';
import { mainPart, makeProjection, type CountryEntry, type RegionFeature } from '../geo/load';
import { ringsOf, type Rings } from './collage';
import type { Bounds } from './math';

/**
 * One region drawn alone in a size x size box, with the projection of the level it belongs to
 * (entry undefined = world). Fitting only scales and moves, so mask fractions match the map.
 */
export function fitShape(
  entry: CountryEntry | undefined,
  feature: RegionFeature,
  size: number,
  pad: number,
): { d: string; b: Bounds; rings: Rings } {
  const main = mainPart(feature);
  const projection = makeProjection(entry).fitExtent(
    [
      [pad, pad],
      [size - pad, size - pad],
    ],
    main,
  );
  const path = geoPath(projection);
  return {
    d: path(feature) ?? '',
    b: path.bounds(main) as Bounds,
    rings: ringsOf(projection, main),
  };
}
