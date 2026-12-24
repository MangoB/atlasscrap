// The photos of one place as a list (stored as a first photo plus an optional collage).
import type { CollageLayout, RegionMask, RegionPhoto } from '../db/schema';

export const MAX_PHOTOS = 4;

/** A place's photos ready to draw: w and h are each photo's own size. */
export interface PlacePhotos {
  layout: CollageLayout | undefined;
  photos: (RegionPhoto & { w: number; h: number })[];
}

/** All photos of a place, in order. */
export const photosOf = ({ collage, ...first }: RegionMask): RegionPhoto[] => [
  first,
  ...(collage?.more ?? []),
];

/** A place's photos with their sizes; missing ones are left out, undefined when none is left. */
export function placePhotos(
  mask: RegionMask,
  sizes: ReadonlyMap<string, { width: number; height: number }> | undefined,
): PlacePhotos | undefined {
  const photos = photosOf(mask).flatMap((m) => {
    const p = sizes?.get(m.photoId);
    return p ? [{ ...m, w: p.width, h: p.height }] : [];
  });
  return photos.length ? { layout: mask.collage?.layout, photos } : undefined;
}

/** The mask for a list of photos; undefined when there is none. */
export function toMask(photos: RegionPhoto[], layout: CollageLayout = 'grid') {
  const [first, ...more] = photos;
  if (!first) return undefined;
  const mask: RegionMask = { ...first, ...(more.length ? { collage: { layout, more } } : {}) };
  return mask;
}
