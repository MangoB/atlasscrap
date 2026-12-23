import { describe, expect, it } from 'vitest';
import {
  clampMask,
  maskRect,
  MAX_SCALE,
  poseFromZoom,
  turn,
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

describe('rotation', () => {
  /** The bbox corners seen from the turned photo must lie inside the unturned rectangle. */
  const covers = (img: { w: number; h: number }, pose: Parameters<typeof maskRect>[2]) => {
    const m = clampMask(B, img, pose);
    const r = maskRect(B, img, m)!;
    const a = (-(m.rotation ?? 0) * Math.PI) / 180;
    return [B[0], B[1], [B[0][0], B[1][1]], [B[1][0], B[0][1]]].every(([px, py]) => {
      const x = r.cx + (px - r.cx) * Math.cos(a) - (py - r.cy) * Math.sin(a);
      const y = r.cy + (px - r.cx) * Math.sin(a) + (py - r.cy) * Math.cos(a);
      return x > r.x - 1e-6 && x < r.x + r.w + 1e-6 && y > r.y - 1e-6 && y < r.y + r.h + 1e-6;
    });
  };
  it('the turned photo always covers the bbox, wherever it is dragged', () => {
    for (let rotation = -180; rotation <= 180; rotation += 7.5)
      for (const img of [wide, tall])
        for (const [offsetX, offsetY] of [
          [0, 0],
          [9, 9],
          [-9, 4],
          [0.1, -9],
        ])
          for (const scale of [1, 1.3, 8])
            expect(covers(img, { offsetX, offsetY, scale, rotation })).toBe(true);
  });
  it('scale 1 is the smallest cover: a quarter turn swaps the photo sides', () => {
    const r = maskRect(B, tall, { offsetX: 0, offsetY: 0, scale: 1, rotation: 90 })!;
    expect(r.w).toBeCloseTo(100); // 1:2 photo lying down over 200 x 100
    expect(r.h).toBeCloseTo(200);
  });
  it('is idempotent and leaves a pose without rotation as it was', () => {
    const once = clampMask(B, tall, { offsetX: 0.3, offsetY: 0.9, scale: 2.5, rotation: 33 });
    const twice = clampMask(B, tall, once);
    expect(twice.offsetX).toBeCloseTo(once.offsetX, 12);
    expect(twice.offsetY).toBeCloseTo(once.offsetY, 12);
    expect(clampMask(B, wide, { offsetX: 0.1, offsetY: 0, scale: 1, rotation: NaN })).toEqual(
      clampMask(B, wide, { offsetX: 0.1, offsetY: 0, scale: 1 }),
    );
  });
  it('turn stays within -180..180', () => {
    expect([turn(undefined, 90), turn(170, 90), turn(-170, -90), turn(5, -5)]).toEqual([
      90, -100, 100, 0,
    ]);
  });
});
