// Share images (docs/PHASE3.md §3.3): drawn on a plain canvas on the main thread, so the page's own
// fonts are used and every photo is re-encoded (no EXIF, no GPS). Coordinates are in a 1080-wide
// space; `scale` only changes the pixel size (preview 0.5, export 1).
import { geoPath } from 'd3-geo';
import type { Status } from '../db/schema';
import { mainPart, makeProjection, type CountryEntry, type RegionFeature } from '../geo/load';
import { pieces, ringsOf } from '../mask/collage';
import type { PlacePhotos } from '../mask/photos';
import { maskRect, type Bounds } from '../mask/math';
import { isBeen } from '../stats/status';

export type ShareSize = 'story' | 'square';
export type Template = 'passport' | 'sticker' | 'year';
export const SIZES: Record<ShareSize, [number, number]> = {
  story: [1080, 1920],
  square: [1080, 1080],
};

export interface Palette {
  ink: string;
  muted: string;
  canvas: string;
  surface: string;
  water: string;
  none: string;
  visited: string;
  lived: string;
  want: string;
  wantStripe: string;
  border: string;
  countryBorder: string;
  chipLived: string;
  chipWant: string;
  blush: string;
  track: string;
}

export interface MapArt {
  features: RegionFeature[];
  entry?: CountryEntry;
  status: (id: string) => Status;
  /** Photos in shapes, already limited to places shown as been there. */
  masks: Map<string, PlacePhotos>;
}

export interface ShareScene {
  size: ShareSize;
  template: Template;
  scale: number;
  colors: Palette;
  map: MapArt;
  title: string;
  big: string; // "23/195"
  unit: string; // "ประเทศ"
  rank: string;
  extra: string; // "ดินแดนอื่นๆ 2 · อยากไป 5"
  appName: string | null;
  seals: CanvasImageSource[]; // earned seals, best first
  mascot?: CanvasImageSource;
  year?: { label: string; lines: string[]; polaroids: string[] };
  photo: (id: string) => Promise<Blob | undefined>;
  /** False once the options changed: the render stops at its next await. */
  alive?: () => boolean;
}

export class Stale extends Error {}
const check = (s: ShareScene) => {
  if (s.alive && !s.alive()) throw new Stale();
};

const HEAD = (px: number, w = 700) => `${w} ${px}px Mali, "Noto Sans Thai Variable", sans-serif`;
const BODY = (px: number, w = 500) => `${w} ${px}px "Noto Sans Thai Variable", sans-serif`;

/** Fonts must be loaded before drawing: a canvas silently falls back otherwise. Thai + Latin samples. */
export const loadFonts = () =>
  Promise.all(
    [HEAD(64), HEAD(40, 600), BODY(32), BODY(32, 700)].map((f) =>
      document.fonts.load(f, 'กขค AaBb 0123'),
    ),
  );

/** ASCII only: no names of people or places. */
export const shareFileName = (size: ShareSize, year: number | null, type: 'png' | 'jpeg') =>
  `atlasscrap-${size}-${year ?? 'all'}.${type === 'jpeg' ? 'jpg' : 'png'}`;

type Ctx = CanvasRenderingContext2D;
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rounded(ctx: Ctx, b: Box, r: number) {
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, r);
}

/** A sticker card: flat ink shadow, fill, ink outline (no ctx.filter: Safari lacks it). */
function card(ctx: Ctx, b: Box, r: number, fill: string, ink: string, shadow = 12, line = 5) {
  rounded(ctx, { ...b, x: b.x + shadow, y: b.y + shadow }, r);
  ctx.fillStyle = ink;
  ctx.fill();
  rounded(ctx, b, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = line;
  ctx.strokeStyle = ink;
  ctx.stroke();
}

/** Text that shrinks to fit maxWidth (never letterSpacing: Thai marks break in Safari). */
function text(
  ctx: Ctx,
  s: string,
  x: number,
  y: number,
  font: (px: number) => string,
  px: number,
  color: string,
  maxWidth: number,
  align: CanvasTextAlign = 'left',
) {
  let size = px;
  ctx.font = font(size);
  while (size > 12 && ctx.measureText(s).width > maxWidth) ctx.font = font((size -= 2));
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(s, x, y);
  return size;
}

/** A tilted pill sticker with text, centred on (cx, cy). */
function pill(
  ctx: Ctx,
  s: string,
  cx: number,
  cy: number,
  px: number,
  fill: string,
  color: string,
  ink: string,
  angle: number,
  maxWidth: number,
  fromLeft = false, // cx is the left edge instead of the centre
) {
  ctx.save();
  ctx.font = HEAD(px);
  let size = px;
  while (size > 14 && ctx.measureText(s).width > maxWidth - px * 1.4) ctx.font = HEAD((size -= 2));
  const w = ctx.measureText(s).width + size * 1.4;
  ctx.translate(fromLeft ? cx + w / 2 : cx, cy);
  ctx.rotate((angle * Math.PI) / 180);
  const h = size * 1.7;
  card(ctx, { x: -w / 2, y: -h / 2, w, h }, h / 2, fill, ink, 8, 4);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, 0, size * 0.06);
  ctx.restore();
}

function hatch(ctx: Ctx, c: Palette) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 12;
  const t = tile.getContext('2d')!;
  t.fillStyle = c.want;
  t.fillRect(0, 0, 12, 12);
  t.strokeStyle = c.wantStripe;
  t.lineWidth = 2.5;
  t.beginPath();
  for (const o of [-12, 0, 12]) {
    t.moveTo(o, 12);
    t.lineTo(o + 12, 0);
  }
  t.stroke();
  return ctx.createPattern(tile, 'repeat')!;
}

const fillOf = (s: Status, c: Palette, want: CanvasPattern) =>
  s === 'visited' ? c.visited : s === 'lived' ? c.lived : s === 'want' ? want : c.none;

/**
 * The map fitted in a box. `die` = a die-cut sticker (white outline and ink shadow, no sea);
 * otherwise a sea card. Photos are decoded one at a time and closed after drawing (iOS memory).
 */
async function drawMap(
  ctx: Ctx,
  scene: ShareScene,
  box: Box,
  opts: { die?: boolean; photos?: boolean } = {},
) {
  const { map, colors: c } = scene;
  // Antarctica would take a wide band on a flat map (and spill out of a die-cut sticker)
  const fit = map.features.filter((f) => f.properties.id !== 'ATA');
  const pad = opts.die ? 24 : 18;
  const projection = makeProjection(map.entry).fitExtent(
    [
      [box.x + pad, box.y + pad],
      [box.x + box.w - pad, box.y + box.h - pad],
    ],
    { type: 'FeatureCollection', features: fit },
  );
  const path = geoPath(projection);
  const fitted = path.bounds({ type: 'FeatureCollection', features: fit });
  const half = (fitted[1][0] - fitted[0][0]) / 2; // as MapView: only a region wider than half the map
  const shapes = fit.map((f) => ({ f, p: new Path2D(path(f) ?? '') }));
  ctx.save();
  if (!opts.die) {
    card(ctx, box, 36, c.water, c.ink, 10, 5);
    rounded(ctx, box, 36);
    ctx.clip();
  } else {
    ctx.lineJoin = 'round';
    ctx.save();
    ctx.translate(10, 10);
    ctx.fillStyle = c.ink;
    for (const s of shapes) ctx.fill(s.p);
    ctx.restore();
    ctx.strokeStyle = c.surface;
    ctx.lineWidth = 12;
    for (const s of shapes) ctx.stroke(s.p);
  }
  const want = hatch(ctx, c);
  for (const s of shapes) {
    ctx.fillStyle = fillOf(map.status(s.f.properties.id), c, want);
    ctx.fill(s.p);
  }
  if (opts.photos !== false)
    for (const s of shapes) {
      const id = s.f.properties.id;
      const place = map.masks.get(id);
      if (!place || !isBeen(map.status(id))) continue;
      const full = path.bounds(s.f) as Bounds;
      const main = full[1][0] - full[0][0] > half ? mainPart(s.f) : s.f;
      const n = place.photos.length;
      const parts =
        n > 1
          ? pieces(ringsOf(projection, main), place.layout ?? 'grid', n).map((q) => ({
              p: new Path2D(q.d),
              b: q.b,
            }))
          : [{ p: s.p, b: main === s.f ? full : (path.bounds(main) as Bounds) }];
      for (const [i, m] of place.photos.entries()) {
        const rect = maskRect(parts[i].b, m, m);
        if (!rect) continue;
        const blob = await scene.photo(m.photoId);
        check(scene);
        const bmp = blob && (await createImageBitmap(blob).catch(() => null));
        if (!bmp) continue; // a missing file keeps the colour
        if (scene.alive && !scene.alive()) {
          bmp.close();
          throw new Stale();
        }
        ctx.save();
        ctx.clip(parts[i].p);
        ctx.translate(rect.cx, rect.cy);
        ctx.rotate(((m.rotation ?? 0) * Math.PI) / 180);
        ctx.drawImage(bmp, -rect.w / 2, -rect.h / 2, rect.w, rect.h);
        ctx.restore();
        bmp.close();
      }
    }
  ctx.strokeStyle = map.entry ? c.border : c.countryBorder;
  ctx.lineWidth = map.entry ? 1.5 : 1;
  for (const s of shapes) ctx.stroke(s.p);
  ctx.restore();
}

function seals(ctx: Ctx, scene: ShareScene, x: number, y: number, size: number, max: number) {
  const list = scene.seals.slice(0, max);
  const gap = size * 0.12;
  const start = x - (list.length * size + (list.length - 1) * gap) / 2;
  list.forEach((img, i) => {
    ctx.save();
    ctx.translate(start + i * (size + gap) + size / 2, y + size / 2);
    ctx.rotate(((i % 2 ? 7 : -8) * Math.PI) / 180);
    ctx.drawImage(img, -size / 2, -size / 2, size, size);
    ctx.restore();
  });
}

async function polaroids(ctx: Ctx, scene: ShareScene, ids: string[], b: Box) {
  const n = ids.length;
  if (!n) return;
  const w = Math.min(b.w / (n * 0.86 + 0.14), b.h / 1.18);
  const step = n > 1 ? (b.w - w) / (n - 1) : 0;
  for (const [i, id] of ids.entries()) {
    const x = n > 1 ? b.x + i * step : b.x + (b.w - w) / 2;
    ctx.save();
    ctx.translate(x + w / 2, b.y + w * 0.59);
    ctx.rotate(([-6, 4, -3][i] * Math.PI) / 180);
    const frame = { x: -w / 2, y: -w * 0.59, w, h: w * 1.18 };
    card(ctx, frame, 10, scene.colors.surface, scene.colors.ink, 8, 4);
    const pad = w * 0.07;
    const pic = { x: frame.x + pad, y: frame.y + pad, w: w - 2 * pad, h: w - 2 * pad };
    ctx.fillStyle = scene.colors.track;
    ctx.fillRect(pic.x, pic.y, pic.w, pic.h);
    const blob = await scene.photo(id);
    const bmp = blob && (await createImageBitmap(blob).catch(() => null));
    if (bmp && scene.alive && !scene.alive()) {
      bmp.close();
      ctx.restore();
      throw new Stale();
    }
    if (bmp) {
      // cover-crop to a square
      const k = Math.max(pic.w / bmp.width, pic.h / bmp.height);
      const sw = pic.w / k;
      const sh = pic.h / k;
      ctx.drawImage(
        bmp,
        (bmp.width - sw) / 2,
        (bmp.height - sh) / 2,
        sw,
        sh,
        pic.x,
        pic.y,
        pic.w,
        pic.h,
      );
      bmp.close();
    }
    ctx.restore();
  }
}

function footer(ctx: Ctx, scene: ShareScene, x: number, y: number, align: CanvasTextAlign) {
  if (!scene.appName) return;
  text(ctx, scene.appName, x, y, (p) => HEAD(p), 34, scene.colors.visited, 600, align);
}

async function passport(ctx: Ctx, s: ShareScene, W: number, H: number) {
  const c = s.colors;
  const story = s.size === 'story';
  ctx.fillStyle = c.canvas;
  ctx.fillRect(0, 0, W, H);
  const page = story ? { x: 56, y: 56, w: 954, h: 1790 } : { x: 40, y: 40, w: 986, h: 986 };
  card(ctx, page, 48, c.surface, c.ink, 14, 6);
  ctx.save();
  ctx.setLineDash([10, 10]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = c.border;
  rounded(ctx, { x: page.x + 22, y: page.y + 22, w: page.w - 44, h: page.h - 44 }, 32);
  ctx.stroke();
  ctx.restore();
  const left = page.x + 64;
  const inner = page.w - 128;
  text(ctx, 'PASSPORT', left, page.y + 110, HEAD, 40, c.visited, inner / 2);
  text(
    ctx,
    s.title,
    page.x + page.w - 64,
    page.y + 110,
    (p) => HEAD(p, 600),
    36,
    c.ink,
    inner / 2,
    'right',
  );
  const mapBox = story
    ? { x: left, y: page.y + 160, w: inner, h: s.map.entry ? 820 : 540 }
    : { x: left, y: page.y + 140, w: inner, h: 470 };
  await drawMap(ctx, s, mapBox);
  if (story) {
    // the stats block and the seals share the space under the map evenly
    const footerTop = page.y + page.h - 130;
    const statsH = 470;
    const sealH = s.seals.length ? 190 : 0;
    const gap = Math.max(
      40,
      (footerTop - (mapBox.y + mapBox.h) - statsH - sealH) / (sealH ? 3 : 2),
    );
    let y = mapBox.y + mapBox.h + gap + 170;
    text(ctx, s.big, W / 2, y, HEAD, 200, c.ink, inner, 'center');
    y += 80;
    text(ctx, s.unit, W / 2, y, (p) => HEAD(p, 600), 52, c.muted, inner, 'center');
    pill(ctx, `★ ${s.rank}`, W / 2, y + 90, 40, c.chipLived, c.ink, c.ink, -3, inner);
    text(ctx, s.extra, W / 2, y + 190, BODY, 34, c.muted, inner, 'center');
    if (sealH) seals(ctx, s, W / 2, y + 190 + gap - 20, 170, 4);
    footer(ctx, s, W / 2, page.y + page.h - 70, 'center');
  } else {
    const y = mapBox.y + mapBox.h + 150;
    const half = inner * 0.55;
    text(ctx, s.big, left, y, HEAD, 130, c.ink, half);
    text(ctx, s.unit, left, y + 56, (p) => HEAD(p, 600), 40, c.muted, half);
    pill(ctx, `★ ${s.rank}`, left + half / 2, y + 130, 30, c.chipLived, c.ink, c.ink, -3, half);
    if (s.seals.length) seals(ctx, s, left + inner * 0.78, y - 110, 120, 3);
    text(ctx, s.extra, left + inner, y + 70, BODY, 26, c.muted, inner * 0.42, 'right');
    footer(ctx, s, left + inner, y + 140, 'right');
  }
}

async function sticker(ctx: Ctx, s: ShareScene, W: number, H: number) {
  const c = s.colors;
  const story = s.size === 'story';
  ctx.fillStyle = c.blush;
  ctx.fillRect(0, 0, W, H);
  // confetti dots
  ctx.fillStyle = 'rgb(255 255 255 / 0.45)';
  for (let y = 30; y < H; y += 60)
    for (let x = (y / 60) % 2 ? 30 : 60; x < W; x += 60) {
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  pill(
    ctx,
    s.title,
    W / 2,
    story ? 140 : 90,
    story ? 52 : 40,
    c.surface,
    c.ink,
    c.ink,
    -3,
    W - 160,
  );
  const mapBox = story
    ? { x: 60, y: 230, w: 960, h: s.map.entry ? 900 : 620 }
    : { x: 50, y: 160, w: 980, h: 520 };
  await drawMap(ctx, s, mapBox, { die: true });
  const y0 = mapBox.y + mapBox.h + (story ? 150 : 110);
  pill(
    ctx,
    `${s.big} ${s.unit}`,
    W / 2 - (story ? 0 : 140),
    y0,
    story ? 84 : 56,
    c.visited,
    c.surface,
    c.ink,
    -4,
    story ? W - 120 : 640,
  );
  pill(
    ctx,
    `★ ${s.rank}`,
    story ? W / 2 + 80 : W / 2 - 140,
    y0 + (story ? 150 : 110),
    story ? 46 : 34,
    c.want,
    c.ink,
    c.ink,
    3,
    story ? W - 240 : 560,
  );
  if (s.seals.length && story) seals(ctx, s, W / 2, y0 + 270, 160, 4);
  else if (s.seals.length) seals(ctx, s, W - 230, y0 - 60, 120, 2);
  if (s.mascot) {
    const m = story ? 220 : 150;
    ctx.save();
    ctx.translate(story ? W - 150 : W - 110, story ? H - 190 : H - 110);
    ctx.rotate(0.14);
    ctx.drawImage(s.mascot, -m / 2, (-m * 1.1875) / 2, m, m * 1.1875);
    ctx.restore();
  }
  if (s.appName)
    pill(
      ctx,
      s.appName,
      story ? 220 : 170,
      H - (story ? 110 : 70),
      story ? 36 : 28,
      c.surface,
      c.visited,
      c.ink,
      -2,
      420,
    );
}

async function year(ctx: Ctx, s: ShareScene, W: number, H: number) {
  const c = s.colors;
  const story = s.size === 'story';
  const y = s.year ?? { label: s.title, lines: [], polaroids: [] };
  ctx.fillStyle = c.chipLived;
  ctx.fillRect(0, 0, W, H);
  const pics = y.polaroids.length;
  if (story) {
    text(ctx, y.label, W / 2, 330, HEAD, 280, c.lived, W - 120, 'center');
    y.lines.forEach((l, i) =>
      pill(
        ctx,
        l,
        W / 2,
        470 + i * 120,
        44,
        [c.surface, c.chipWant, c.surface][i % 3],
        c.ink,
        c.ink,
        i % 2 ? 3 : -3,
        W - 160,
      ),
    );
    const top = 470 + y.lines.length * 120 + 20;
    if (pics) await polaroids(ctx, s, y.polaroids.slice(0, 3), { x: 90, y: top, w: 900, h: 420 });
    const mapTop = pics ? top + 500 : top + 20;
    await drawMap(ctx, s, { x: 90, y: mapTop, w: 900, h: H - mapTop - 170 });
    footer(ctx, s, W / 2, H - 70, 'center');
  } else {
    text(ctx, y.label, 70, 230, HEAD, 200, c.lived, pics ? 520 : 940);
    y.lines.forEach((l, i) =>
      pill(
        ctx,
        l,
        70,
        320 + i * 92,
        32,
        [c.surface, c.chipWant, c.surface][i % 3],
        c.ink,
        c.ink,
        i % 2 ? 3 : -3,
        480,
        true,
      ),
    );
    if (pics) {
      await polaroids(ctx, s, y.polaroids.slice(0, 2), { x: 600, y: 70, w: 420, h: 420 });
      await drawMap(ctx, s, { x: 70, y: 640, w: 940, h: 340 });
    } else {
      await drawMap(ctx, s, { x: 560, y: 280, w: 450, h: 700 });
    }
    footer(ctx, s, pics ? W - 70 : 70, H - 40, pics ? 'right' : 'left');
  }
}

const TEMPLATES = { passport, sticker, year };

/** Draws the scene into the canvas (resized to the template size times scale). */
export async function renderShare(canvas: HTMLCanvasElement, scene: ShareScene): Promise<void> {
  const [W, H] = SIZES[scene.size];
  canvas.width = Math.round(W * scene.scale);
  canvas.height = Math.round(H * scene.scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.setTransform(scene.scale, 0, 0, scene.scale, 0, 0);
  ctx.imageSmoothingQuality = 'high';
  await TEMPLATES[scene.template](ctx, scene, W, H);
}

export const toBlob = (canvas: HTMLCanvasElement, type: 'png' | 'jpeg') =>
  new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), `image/${type}`, 0.92),
  );
