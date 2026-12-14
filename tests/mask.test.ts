import { describe, expect, it } from 'vitest';
import {
  clampMask,
  maskRect,
  MAX_SCALE,
  poseFromZoom,
  zoomFromPose,
  type Bounds,
} from '../src/lib/mask/math';

const B: Bounds = [
  [100, 50],
  [300, 150],
]; // 200 x 100, centre (200, 100)
const wide = { w: 4000, h: 1000 }; // 4:1
const tall = { w: 1000, h: 2000 }; // 1:2

describe('maskRect', () => {
  it('at reset the photo just covers the bbox, centred', () => {
    // tall: cover = max(200/1000, 100/2000) = 0.2 → 200 x 400
    expect(maskRect(B, tall, { offsetX: 0, offsetY: 0, scale: 1 })).toEqual({
      x: 100,
      y: -100,
      w: 200,
      h: 400,
      cx: 200,
      cy: 100,
    });
    // wide: cover = max(0.05, 0.1) = 0.1 → 400 x 100
    const r = maskRect(B, wide, { offsetX: 0, offsetY: 0, scale: 1 })!;
    expect([r.w, r.h]).toEqual([400, 100]);
  });

  it('offsets are fractions of the bbox, so the picture scales with the map', () => {
    const pose = { offsetX: 0.25, offsetY: -0.5, scale: 2 };
    const r1 = maskRect(B, wide, pose)!;
    const B2: Bounds = [
      [0, 0],
      [600, 300],
    ]; // same shape, 3x
    const r2 = maskRect(B2, wide, pose)!;
    expect(r2.w / r1.w).toBeCloseTo(3);
    expect((r2.cx - 300) / 600).toBeCloseTo((r1.cx - 200) / 200);
    expect((r2.cy - 150) / 300).toBeCloseTo((r1.cy - 100) / 100);
  });

  it('always covers the bbox, whatever the stored values', () => {
    for (const pose of [
      { offsetX: 10, offsetY: -10, scale: 0.01 },
      { offsetX: -3, offsetY: 3, scale: 100 },
      { offsetX: NaN, offsetY: Infinity, scale: NaN },
    ])
      for (const img of [wide, tall]) {
        const r = maskRect(B, img, pose)!;
        expect(r.x).toBeLessThanOrEqual(100 + 1e-9);
        expect(r.y).toBeLessThanOrEqual(50 + 1e-9);
        expect(r.x + r.w).toBeGreaterThanOrEqual(300 - 1e-9);
        expect(r.y + r.h).toBeGreaterThanOrEqual(150 - 1e-9);
        expect(r.w / maskRect(B, img, { offsetX: 0, offsetY: 0, scale: 1 })!.w).toBeLessThanOrEqual(
          MAX_SCALE,
        );
      }
  });

  it('no picture for an empty shape or a photo without size', () => {
    const flat: Bounds = [
      [0, 0],
      [10, 0],
    ];
    expect(maskRect(flat, wide, { offsetX: 0, offsetY: 0, scale: 1 })).toBeNull();
    expect(maskRect(B, { w: 0, h: 10 }, { offsetX: 0, offsetY: 0, scale: 1 })).toBeNull();
    const inf: Bounds = [
      [Infinity, Infinity],
      [-Infinity, -Infinity],
    ]; // d3 bounds of an empty feature
    expect(maskRect(inf, wide, { offsetX: 0, offsetY: 0, scale: 1 })).toBeNull();
    expect(clampMask(inf, wide, { offsetX: 1, offsetY: 1, scale: 3 })).toEqual({
      offsetX: 0,
      offsetY: 0,
      scale: 1,
    });
  });
});

describe('clampMask', () => {
  it('keeps scale in 1..8 and the offset within what the scale allows', () => {
    expect(clampMask(B, wide, { offsetX: 5, offsetY: 5, scale: 20 })).toEqual({
      // s = 0.1 * 8 → 3200 x 800; limX = (3200 - 200) / 400 = 7.5; limY = (800 - 100) / 200 = 3.5
      offsetX: 5,
      offsetY: 3.5,
      scale: 8,
    });
    // at scale 1 a wide photo can slide sideways but not up/down
    expect(clampMask(B, wide, { offsetX: -9, offsetY: 0.2, scale: 1 })).toEqual({
      offsetX: -0.5,
      offsetY: 0,
      scale: 1,
    });
  });

  it('never returns -0 or NaN', () => {
    const m = clampMask(B, tall, { offsetX: -0, offsetY: NaN, scale: -1 });
    expect(Object.is(m.offsetX, -0)).toBe(false);
    expect(m).toEqual({ offsetX: 0, offsetY: 0, scale: 1 });
  });

  it('is idempotent', () => {
    const once = clampMask(B, tall, { offsetX: 0.3, offsetY: 0.9, scale: 2.5 });
    expect(clampMask(B, tall, once)).toEqual(once);
  });
});

describe('editor transform', () => {
  it('pose ↔ zoom round-trips', () => {
    const pose = { offsetX: 0.125, offsetY: -0.375, scale: 2.5 };
    expect(poseFromZoom(zoomFromPose(pose, B), B)).toEqual(pose);
    expect(zoomFromPose(pose, B)).toEqual({ k: 2.5, x: 25, y: -37.5 });
  });
});
