// Photo-in-shape geometry, shared by the map, the editor and (Phase 3) the Canvas export.
// A mask is stored as fractions of the region's projected bounding box, so the same values
// give the same picture at any size.

export type Bounds = [[number, number], [number, number]]; // d3 path.bounds(feature)
export interface Aspect {
  w: number; // Photo.width/height (display size), never the decoded thumb
  h: number;
}
export interface MaskPose {
  offsetX: number; // photo centre minus bbox centre, in bbox widths
  offsetY: number; // ... in bbox heights
  scale: number; // 1 = the photo just covers the bbox
}
export interface MaskRect {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

export const MAX_SCALE = 8;
export const RESET: MaskPose = { offsetX: 0, offsetY: 0, scale: 1 };

const finite = (n: number) => Number.isFinite(n);

function box(b: Bounds, img: Aspect) {
  const bw = b[1][0] - b[0][0];
  const bh = b[1][1] - b[0][1];
  // an empty or broken shape, or a photo without a size, has no picture (the map shows colour)
  if (![bw, bh, img.w, img.h, b[0][0], b[0][1]].every(finite) || bw <= 0 || bh <= 0) return null;
  if (img.w <= 0 || img.h <= 0) return null;
  return { bw, bh, cover: Math.max(bw / img.w, bh / img.h) };
}

/** Keeps a pose inside what the UI allows: scale 1..max, and the photo always covers the bbox. */
export function clampMask(b: Bounds, img: Aspect, m: MaskPose, maxScale = MAX_SCALE): MaskPose {
  const k = box(b, img);
  if (!k) return { ...RESET };
  const scale = finite(m.scale) ? Math.min(Math.max(1, maxScale), Math.max(1, m.scale)) : 1;
  const s = k.cover * scale;
  const limX = (img.w * s - k.bw) / (2 * k.bw);
  const limY = (img.h * s - k.bh) / (2 * k.bh);
  const clamp = (v: number, lim: number) => (finite(v) ? Math.min(lim, Math.max(-lim, v)) + 0 : 0); // + 0 turns -0 into 0
  return { offsetX: clamp(m.offsetX, limX), offsetY: clamp(m.offsetY, limY), scale };
}

/** Where to draw the photo for a (clamped) mask; null when the shape or photo has no size. */
export function maskRect(b: Bounds, img: Aspect, pose: MaskPose): MaskRect | null {
  const k = box(b, img);
  if (!k) return null;
  const m = clampMask(b, img, pose);
  const s = k.cover * m.scale;
  const w = img.w * s;
  const h = img.h * s;
  const cx = (b[0][0] + b[1][0]) / 2 + m.offsetX * k.bw;
  const cy = (b[0][1] + b[1][1]) / 2 + m.offsetY * k.bh;
  return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy };
}

/**
 * Editor (no guards: always pass the result through clampMask before saving, R21):
 * a d3-zoom transform {k, x, y} in a frame whose origin is the bbox centre maps to a pose.
 * zoomFromPose is its inverse.
 */
export function poseFromZoom(t: { k: number; x: number; y: number }, b: Bounds): MaskPose {
  const bw = b[1][0] - b[0][0];
  const bh = b[1][1] - b[0][1];
  return { scale: t.k, offsetX: t.x / bw, offsetY: t.y / bh };
}

export function zoomFromPose(m: MaskPose, b: Bounds): { k: number; x: number; y: number } {
  const bw = b[1][0] - b[0][0];
  const bh = b[1][1] - b[0][1];
  return { k: m.scale, x: m.offsetX * bw, y: m.offsetY * bh };
}
