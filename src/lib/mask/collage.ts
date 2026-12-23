// Several photos in one place (docs/PHASE5.md 5C): the shape itself is cut into pieces of equal
// area, so every photo gets a real part of it however slanted or thin the place is. Each piece then
// works like a small place: its own clip path and bounding box for the usual mask geometry.
import { geoPath, type GeoProjection } from 'd3-geo';
import type { CollageLayout } from '../db/schema';
import type { RegionFeature } from '../geo/load';
import type { Bounds } from './math';

type Point = [number, number];
export type Rings = Point[][];
export interface Piece {
  d: string;
  b: Bounds;
}

/** The projected outline as rings of points (d3 draws polygons as straight lines only). */
export function ringsOf(projection: GeoProjection, feature: RegionFeature): Rings {
  const rings: Rings = [];
  const ctx = {
    moveTo: (x: number, y: number) => void rings.push([[x, y]]),
    lineTo: (x: number, y: number) => void rings.at(-1)!.push([x, y]),
    closePath() {},
    beginPath() {},
    arc() {},
  };
  geoPath(projection, ctx)(feature);
  return rings;
}

/** The part of the rings on one side of the line axis = at (Sutherland-Hodgman). */
function half(rings: Rings, axis: 0 | 1, at: number, below: boolean): Rings {
  const inside = (p: Point) => (below ? p[axis] <= at : p[axis] >= at);
  return rings.flatMap((ring) => {
    const out: Rings[number] = [];
    ring.forEach((p, i) => {
      const prev = ring.at(i - 1)!;
      if (inside(p) !== inside(prev)) {
        const f = (at - prev[axis]) / (p[axis] - prev[axis]);
        const other = prev[1 - axis] + f * (p[1 - axis] - prev[1 - axis]);
        out.push(axis === 0 ? [at, other] : [other, at]);
      }
      if (inside(p)) out.push(p);
    });
    return out.length > 2 ? [out] : [];
  });
}

/** Holes wind the other way, so the plain sum already leaves them out. */
const area = (rings: Rings) =>
  Math.abs(
    rings.reduce(
      (sum, r) =>
        sum +
        r.reduce((n, p, i) => {
          const q = r[(i + 1) % r.length];
          return n + p[0] * q[1] - q[0] * p[1];
        }, 0),
      0,
    ) / 2,
  );

function boundsOf(rings: Rings): Bounds {
  const b: Bounds = [
    [Infinity, Infinity],
    [-Infinity, -Infinity],
  ];
  for (const [x, y] of rings.flat()) {
    b[0] = [Math.min(b[0][0], x), Math.min(b[0][1], y)];
    b[1] = [Math.max(b[1][0], x), Math.max(b[1][1], y)];
  }
  return b;
}

/** Cuts into two so that the first piece has `share` of the area, with a gap between them. */
function cut(rings: Rings, axis: 0 | 1, share: number, gap: number): [Rings, Rings] {
  const b = boundsOf(rings);
  const goal = area(rings) * share;
  let [lo, hi] = [b[0][axis], b[1][axis]];
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (area(half(rings, axis, mid, true)) < goal) lo = mid;
    else hi = mid;
  }
  return [half(rings, axis, lo - gap / 2, true), half(rings, axis, lo + gap / 2, false)];
}

/** n pieces of equal area side by side along one axis. */
function strips(rings: Rings, axis: 0 | 1, n: number, gap: number): Rings[] {
  if (n < 2) return [rings];
  const [first, rest] = cut(rings, axis, 1 / n, gap);
  return [first, ...strips(rest, axis, n - 1, gap)];
}

export const wider = (b: Bounds) => b[1][0] - b[0][0] > b[1][1] - b[0][1];

/** The shape cut for n photos. 'grid': 2 x 2, two across the longer side, or for three photos one large piece and two small. */
export function pieces(rings: Rings, layout: CollageLayout, n: number): Piece[] {
  const b = boundsOf(rings);
  const gap = Math.sqrt(area(rings)) * 0.015; // the status colour shows through, like paper between photos
  let parts: Rings[];
  if (layout === 'rows') parts = strips(rings, 1, n, gap);
  else if (layout === 'cols') parts = strips(rings, 0, n, gap);
  else {
    const axis = wider(b) ? 0 : 1;
    const [one, two] = strips(rings, axis, 2, gap);
    const across = (r: Rings) => strips(r, axis === 0 ? 1 : 0, 2, gap);
    parts = [...(n < 4 ? [one] : across(one)), ...(n < 3 ? [two] : across(two))];
  }
  return parts.map((r) => ({
    d: r
      .map((ring) => `M${ring.map((p) => p.map((v) => +v.toFixed(3)).join()).join('L')}Z`)
      .join(''),
    b: boundsOf(r),
  }));
}
