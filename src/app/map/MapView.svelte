<script lang="ts">
  import { geoPath, geoTransform, type GeoProjection } from 'd3-geo';
  import { select } from 'd3-selection';
  import 'd3-transition';
  import {
    zoom,
    zoomIdentity,
    zoomTransform,
    type ZoomBehavior,
    type ZoomTransform,
  } from 'd3-zoom';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import { untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { THUMB_EDGE } from '../../lib/photos/process';
  import type { Status } from '../../lib/db/schema';
  import {
    frameOf,
    mainPart,
    makeProjection,
    type CountryEntry,
    type Level,
  } from '../../lib/geo/load';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import type { MapDisplay } from '../../lib/db/services';
  import { pieces, ringsOf, type Piece } from '../../lib/mask/collage';
  import type { PlacePhotos } from '../../lib/mask/photos';
  import { maskRect, type Bounds, type MaskRect } from '../../lib/mask/math';
  import { photoSrc } from '../photos/photoSrc';
  import Stamp from './Stamp.svelte';

  interface Props {
    level: Level;
    entry?: CountryEntry; // undefined = world
    label: string;
    statusOf: (id: string) => Status;
    statusText?: (id: string) => string; // tooltip/label override, e.g. "in this trip" when picking
    selected: string | null;
    onselect: (id: string) => void;
    onstatus?: (id: string, status: Status) => void;
    ondrill?: (id: string) => void;
    onup?: () => void;
    autofocus?: boolean; // false: a new level does not pull focus from the page (e.g. the welcome card)
    maskOf?: (id: string) => PlacePhotos | undefined;
    display?: MapDisplay;
  }
  let {
    level,
    entry,
    label,
    statusOf,
    statusText,
    selected,
    onselect,
    onstatus,
    ondrill,
    onup,
    autofocus = true,
    maskOf = () => undefined,
    display = 'color',
  }: Props = $props();
  const uid = $props.id(); // clipPath ids: unique per map (the trip page has its own), never from data

  const WIDTH = 1000;
  const ANTARCTIC_STRIP = 24;
  const PAD = 16;
  const MIN_HIT = 6; // regions smaller than this (viewBox units) get an invisible hit circle
  const coarse = matchMedia('(pointer: coarse)').matches;
  const HIT_PX = coarse ? 24 : 16; // its diameter on screen, whatever the zoom or window size
  const KEY_STATUS: Record<string, Status> = {
    '1': 'visited',
    '2': 'lived',
    '3': 'want',
    '0': 'none',
  };

  // a place's shape cut for a collage; kept, so moving a photo does not cut again
  function cutter(rings: () => ReturnType<typeof ringsOf>) {
    let key = '';
    let last: Piece[] = [];
    return (layout: PlacePhotos['layout'], n: number) => {
      const k = `${layout}${n}`;
      if (k !== key) [key, last] = [k, pieces(rings(), layout ?? 'grid', n)];
      return last;
    };
  }

  // Project once per level; zoom only moves the camera <g> (no re-projection, no state per frame).
  const scene = $derived.by(() => {
    const projection = makeProjection(entry);
    const subject = entry ? frameOf(entry, level.features) : { type: 'Sphere' as const };
    projection.fitWidth(WIDTH - 2 * PAD, subject);
    const path = geoPath(projection);
    // world: the height stops a strip below Antarctica's coast, so it stays clickable at the
    // bottom edge instead of filling a wide band on the flat map
    let [[, y0], [, y1]] = path.bounds(subject);
    const ata = entry ? undefined : level.features.find((f) => f.properties.id === 'ATA');
    if (ata) y1 = Math.min(y1, path.bounds(ata)[0][1] + ANTARCTIC_STRIP);
    projection.translate([projection.translate()[0] + PAD, projection.translate()[1] - y0 + PAD]);
    const regions = level.features.map((f) => {
      // only a region crossing the 180° line is wider than half the map (mainPart is costly)
      const full = path.bounds(f);
      const main = full[1][0] - full[0][0] > WIDTH / 2 ? mainPart(f) : f;
      const [[bx0, by0], [bx1, by1]] = main === f ? full : path.bounds(main);
      const small = Math.max(bx1 - bx0, by1 - by0) < MIN_HIT;
      return {
        id: f.properties.id,
        p: f.properties,
        d: path(f) ?? '',
        cut: cutter(() => ringsOf(projection, main)),
        small,
        c: path.centroid(main),
        b: [
          [bx0, by0],
          [bx1, by1],
        ] as Bounds,
      };
    });
    const height = y1 - y0 + 2 * PAD;
    return {
      entry,
      projection,
      path,
      height,
      inset: makeInset(height),
      sphere: entry ? null : path({ type: 'Sphere' }),
      regions,
      borders: path(level.borders) ?? '',
      outline: path(level.outline) ?? '',
    };
  });

  // Enlarged copy of tiny neighbouring regions (Bangkok and vicinity) drawn in an empty corner.
  // The copies are click targets only: keyboard and screen readers use the real paths (counted once).
  function makeInset(height: number) {
    const spec = entry?.inset;
    if (!spec) return null;
    const features = level.features.filter((f) => spec.ids.includes(f.properties.id));
    const [fx, fy, fw] = spec.box;
    const box = { x: fx * WIDTH, y: fy * height, size: fw * WIDTH };
    const proj = makeProjection(entry).fitExtent(
      [
        [box.x + box.size * 0.05, box.y + box.size * 0.15],
        [box.x + box.size * 0.95, box.y + box.size * 0.95],
      ],
      { type: 'FeatureCollection', features },
    );
    const path = geoPath(proj);
    return {
      ...box,
      path,
      label: spec.label,
      regions: features.map((f) => ({
        id: f.properties.id,
        d: path(f) ?? '',
        b: path.bounds(f) as Bounds,
        cut: cutter(() => ringsOf(proj, f)),
      })),
    };
  }

  // Keyboard order: names sorted for the current language.
  const order = $derived.by(() => {
    const collator = new Intl.Collator(i18n.locale);
    const key = i18n.locale === 'th' ? 'name_th' : 'name_en';
    return scene.regions.map((r) => r.p).toSorted((a, b) => collator.compare(a[key], b[key]));
  });

  let focusId = $state<string | null>(null);
  const tabStop = $derived(
    focusId && scene.regions.some((r) => r.id === focusId)
      ? focusId
      : selected && scene.regions.some((r) => r.id === selected)
        ? selected
        : (order[0]?.id ?? null),
  );

  // English UI shows English names only; Thai UI adds the English name as a helper
  const nameOf = (p: { name_th: string; name_en: string }) =>
    i18n.locale === 'th' ? `${p.name_th} (${p.name_en})` : p.name_en;
  const shows = (id: string) => (display === 'color' ? undefined : maskOf(id));
  const describe = (id: string, p: { name_th: string; name_en: string }) =>
    `${nameOf(p)} · ${statusText ? statusText(id) : t(`status.${statusOf(id)}`)}${
      shows(id) ? ` · ${t('map.hasPhoto')}` : ''
    }`;
  // "photos" mode: places without a photo are drawn as 'none' (their status is still read out)
  const fillOf = (id: string) => (display === 'photo' && !shows(id) ? 'none' : statusOf(id));
  /** What to draw for a place's photos: each with its clip shape and rectangle. */
  type Shape = { d: string; b: Bounds; cut: ReturnType<typeof cutter> };
  const drawn = (r: Shape, place: PlacePhotos | undefined) => {
    if (!place) return [];
    const parts = place.photos.length > 1 ? r.cut(place.layout, place.photos.length) : [r];
    return place.photos.flatMap((m, i) => {
      const rect = maskRect(parts[i].b, m, m);
      return rect ? [{ m, i, rect, d: parts[i].d }] : [];
    });
  };

  // text is derived, so it follows status and language changes while the tip is open
  let tip = $state<{ id: string; x: number; y: number } | null>(null);
  const tipText = $derived.by(() => {
    const p = tip && propsOf(tip.id);
    return p ? describe(tip!.id, p) : '';
  });
  let svg: SVGSVGElement;
  let camera: SVGGElement;
  let z: ZoomBehavior<SVGSVGElement, unknown>;
  let hits: SVGCircleElement[] = [];
  let k = 1;

  // The selected place is a die-cut sticker lifted off the map. A province only a few pixels wide
  // gets a smaller lift and rim, so it is not buried under its own edge.
  const LIFT = { px: 5, rim: 5.5, share: 0.12, minPx: 2, minRim: 2 };
  let lift = $state<SVGGElement>();
  /** Short side of the selected place, in map units: far islands (Tokyo, Portugal) do not count. */
  const shortSide = $derived.by(() => {
    const f = level.features.find((x) => x.properties.id === selected);
    if (!f) return 0;
    const [[x0, y0], [x1, y1]] = scene.path.bounds(largestPart(scene.path, f));
    return Math.min(x1 - x0, y1 - y0);
  });

  /** Screen pixels per map unit at zoom 1 (the viewBox is fitted by its tighter side). */
  const screenScale = () => Math.min(svg.clientWidth / WIDTH, svg.clientHeight / scene.height) || 1;

  /** Everything with a fixed size on screen: runs on zoom, resize, level change and selection. */
  function sizeOnScreen() {
    const pxPerUnit = screenScale() * k;
    for (const h of hits) h.setAttribute('r', String(HIT_PX / 2 / pxPerUnit));
    if (!lift || !shortSide) return;
    const room = LIFT.share * shortSide * pxPerUnit;
    const px = Math.min(LIFT.px, Math.max(LIFT.minPx, room));
    const rim = Math.min(LIFT.rim, Math.max(LIFT.minRim, room));
    lift.setAttribute('transform', `translate(${-px / pxPerUnit} ${-px / pxPerUnit})`);
    lift.parentElement!.style.setProperty('--rim', `${rim * 2}px`); // half of a stroke is outside
  }

  function zoomable(el: SVGSVGElement) {
    z = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 40])
      .on('zoom', (e) => {
        if (!camera) return; // a transition can still tick after unmount
        k = e.transform.k;
        camera.setAttribute('transform', e.transform.toString());
        sizeOnScreen();
        tip = null;
      })
      .on('end', () => {
        clearTimeout(sharpTimer);
        sharpTimer = setTimeout(sharpen, 150);
      });
    select(el).call(z).on('dblclick.zoom', null);
    return () => {
      select(el).interrupt().on('.zoom', null);
    };
  }

  // New level: back to the full view, refresh the small-region hit list, keep keyboard focus in the map.
  $effect(() => {
    void scene;
    untrack(() => {
      const hadFocus =
        svg.contains(document.activeElement) ||
        (document.activeElement === document.body && (inMap || (autofocus && !coarse)));
      // panning stops with the map's edge at the middle of the view (never dragged fully away)
      z?.translateExtent([
        [-WIDTH / 2, -scene.height / 2],
        [WIDTH * 1.5, scene.height * 1.5],
      ]);
      const from = transition;
      transition = null;
      cancelAnimationFrame(raf); // an unfinished morph or zoom-out belongs to the old level
      morphing = false;
      if (z) z.transform(select(svg).interrupt(), zoomIdentity);
      if (from?.kind === 'morph' && entry && !from.entry) morph(from);
      else if (from?.kind === 'out' && !entry) zoomOutFrom(from.id);
      lastScene = scene;
      sharp.clear();
      hits = [...svg.querySelectorAll<SVGCircleElement>('circle.hit')];
      sizeOnScreen();
      if (hadFocus) svg.querySelector<SVGPathElement>('path.region[tabindex="0"]')?.focus();
    });
  });
  $effect(() => () => {
    cancelAnimationFrame(raf);
    clearTimeout(sharpTimer);
  });

  // ---- sharper photos when zoomed in (AC-K14): the 512px thumb is swapped for the display image
  // for the few photos shown much larger than it, once a zoom ends (never mid-gesture)
  const MAX_SHARP = 12;
  const sharp = new SvelteSet<string>(); // `${regionId}/${photo index}`
  let sharpTimer: ReturnType<typeof setTimeout> | undefined;
  function sharpen() {
    if (!svg || display === 'color') return sharp.clear();
    const { k, x: tx, y: ty } = zoomTransform(svg);
    const s = screenScale();
    const dpr = devicePixelRatio || 1;
    const want = scene.regions
      .flatMap((r) => {
        const [[x0, y0], [x1, y1]] = r.b;
        const onScreen =
          x1 * k + tx > 0 && x0 * k + tx < WIDTH && y1 * k + ty > 0 && y0 * k + ty < scene.height;
        if (!onScreen) return [];
        return drawn(r, maskOf(r.id)).flatMap(({ m, i, rect }) => {
          const id = `${r.id}/${i}`;
          const thumbW = m.w >= m.h ? THUMB_EDGE : (THUMB_EDGE * m.w) / m.h;
          const ratio = (rect.w * k * s * dpr) / thumbW;
          // hysteresis: up above 1.5x, back down below 1x
          return ratio > (sharp.has(id) ? 1 : 1.5) ? [{ id, ratio }] : [];
        });
      })
      .toSorted((a, b) => b.ratio - a.ratio)
      .slice(0, MAX_SHARP)
      .map((w) => w.id);
    for (const id of [...sharp]) if (!want.includes(id)) sharp.delete(id);
    for (const id of want) sharp.add(id);
  }
  // also after a display-mode or photo change while zoomed in, not only after a zoom
  $effect(() => {
    void display;
    for (const r of scene.regions) maskOf(r.id);
    untrack(() => {
      clearTimeout(sharpTimer);
      sharpTimer = setTimeout(sharpen, 200);
    });
  });
  $effect(() => {
    const ro = new ResizeObserver(sizeOnScreen);
    ro.observe(svg);
    return () => ro.disconnect();
  });

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- level transitions (§3.1: fly to the country, then morph projections; reduced motion = instant) ----
  type Pending =
    | {
        kind: 'morph';
        entry: CountryEntry | undefined;
        projection: GeoProjection;
        camera: ZoomTransform;
        // stage size before the level change (the side panel closes with it and the stage widens)
        cw: number;
        ch: number;
      }
    | { kind: 'out'; id: string };
  let transition: Pending | null = null;
  let lastScene: typeof scene | null = null;
  let morphing = $state(false);
  let raf = 0;

  const fitTransform = (id: string) => {
    const r = scene.regions.find((x) => x.id === id);
    if (!r) return zoomIdentity;
    const [[x0, y0], [x1, y1]] = r.b;
    const k = Math.min(40, 0.9 / Math.max((x1 - x0) / WIDTH, (y1 - y0) / scene.height));
    return zoomIdentity
      .translate(WIDTH / 2, scene.height / 2)
      .scale(k)
      .translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
  };

  /** Flies the camera onto a region, then the next level change morphs into it. */
  export async function flyTo(id: string) {
    if (reduced()) return;
    const start = scene;
    await select(svg)
      .transition()
      .duration(700)
      .call(z.transform, fitTransform(id))
      .end()
      .catch(() => {});
    // the level changed (or the map unmounted) during the flight: nothing to morph from
    if (!camera || scene !== start) return;
    transition = {
      kind: 'morph',
      entry,
      projection: scene.projection,
      camera: zoomTransform(svg), // where the camera really is (a wheel/drag may have moved it)
      cw: svg.clientWidth,
      ch: svg.clientHeight,
    };
  }

  /** Drops a pending level transition (the drill was abandoned). */
  export function cancelTransition() {
    transition = null;
  }

  /** The next level change (to the world) starts zoomed on this country and zooms out. */
  export function zoomOutNext(id: string) {
    if (!reduced()) transition = { kind: 'out', id };
  }

  function zoomOutFrom(id: string) {
    z.transform(select(svg), fitTransform(id));
    // start after the new level's first paint, so its render does not eat the animation's frames
    raf = requestAnimationFrame(() =>
      select(svg).transition().duration(600).call(z.transform, zoomIdentity),
    );
  }

  const ease = (u: number) => u * u * (3 - 2 * u);

  // Paths are rewritten directly (not through state) each frame; the scene's own `d` is restored at the end.
  function morph({
    projection: fromProj,
    camera,
    cw: cw0,
    ch: ch0,
  }: Extract<Pending, { kind: 'morph' }>) {
    const to = scene.projection;
    const nodes = [...svg.querySelectorAll<SVGPathElement>('path.region')];
    const features = nodes.map((n) => level.features.find((f) => f.properties.id === n.dataset.id));
    const final = scene.regions.map((r) => r.d);
    // the levels' viewBoxes differ in height; map old viewBox units to screen, then to new units
    // (preserveAspectRatio xMidYMid meet)
    const cw = svg.clientWidth;
    const ch = svg.clientHeight;
    const fit = (h: number, cw: number, ch: number) => {
      const s = Math.min(cw / WIDTH, ch / h);
      return { s, ox: (cw - WIDTH * s) / 2, oy: (ch - h * s) / 2 };
    };
    // the svg's left/top edge stays put when the panel closes, so only the size differs
    const v0 = fit(lastScene?.height ?? scene.height, cw0, ch0);
    const v1 = fit(scene.height, cw, ch);
    const remap = (x: number, y: number) => [
      (v0.ox + v0.s * x - v1.ox) / v1.s,
      (v0.oy + v0.s * y - v1.oy) / v1.s,
    ];
    morphing = true;
    const t0 = performance.now();
    const frame = (now: number) => {
      const a = ease(Math.min(1, (now - t0) / 450));
      const path = geoPath(
        geoTransform({
          point(x, y) {
            const p = fromProj([x, y])!;
            const q = to([x, y])!;
            const [cx, cy] = camera.apply(p);
            const [sx, sy] = remap(cx, cy);
            this.stream.point(sx * (1 - a) + q[0] * a, sy * (1 - a) + q[1] * a);
          },
        }),
      );
      nodes.forEach((n, i) => {
        const f = features[i];
        if (f) n.setAttribute('d', path(f) ?? '');
      });
      if (a < 1) raf = requestAnimationFrame(frame);
      else {
        nodes.forEach((n, i) => n.setAttribute('d', final[i]));
        morphing = false;
      }
    };
    frame(t0); // first frame now, before the browser paints the final `d`
  }
  // ---- a stamp pops where a place was just marked (screen space, so it ignores the zoom)
  let stampAt = $state<{
    n: number;
    x: number;
    y: number;
    status: Exclude<Status, 'none'>;
    confetti: boolean;
  } | null>(null);
  let stamps = 0;
  export function stamp(id: string, status: Exclude<Status, 'none'>, confetti: boolean) {
    const m = camera?.getScreenCTM();
    const at = stampPoint(id);
    if (!at || !m || morphing) return;
    const p = new DOMPoint(at[0], at[1]).matrixTransform(m);
    const box = svg.getBoundingClientRect();
    const x = p.x - box.left;
    const y = p.y - box.top;
    if (x < 0 || y < 0 || x > box.width || y > box.height) return; // the place is off screen
    stampAt = {
      n: ++stamps,
      x: Math.min(Math.max(x, 40), box.width - 40),
      y: Math.min(Math.max(y, 40), box.height - 40),
      status,
      confetti,
    };
  }
  /** Where a stamp lands: the enlarged inset copy if there is one, else the largest part of the shape
   * (France's centroid with French Guiana falls in the Atlantic). */
  function stampPoint(id: string): [number, number] | null {
    const path = scene.inset?.regions.some((r) => r.id === id) ? scene.inset.path : scene.path;
    const f = level.features.find((x) => x.properties.id === id);
    return f ? path.centroid(largestPart(path, f)) : null;
  }
  function largestPart(path: typeof scene.path, f: (typeof level.features)[number]) {
    if (f.geometry.type !== 'MultiPolygon') return f;
    const parts = f.geometry.coordinates.map((coordinates) => ({
      type: 'Polygon' as const,
      coordinates,
    }));
    return parts.reduce((a, b) => (path.area(b) > path.area(a) ? b : a));
  }

  /** Buttons and + / − keys: the same as wheel or pinch, for people who cannot use those. */
  function zoomBy(factor: number) {
    select(svg)
      .transition()
      .duration(reduced() ? 0 : 200)
      .call(z.scaleBy, factor);
  }

  /** Moves the camera only when a place is outside the view (zoomed in). */
  function reveal(id: string) {
    const r = scene.regions.find((x) => x.id === id);
    if (!r || !z) return;
    let cx = (r.b[0][0] + r.b[1][0]) / 2;
    let cy = (r.b[0][1] + r.b[1][1]) / 2;
    // Okinawa itself is off the frame even at 1x: its inset copy is what to show
    if (cx < 0 || cx > WIDTH || cy < 0 || cy > scene.height) [cx, cy] = stampPoint(id) ?? [cx, cy];
    const [x, y] = zoomTransform(svg).apply([cx, cy]);
    if (x < 0 || x > WIDTH || y < 0 || y > scene.height) z.translateTo(select(svg), cx, cy);
  }
  // a place chosen by tap, search or link stays in sight
  $effect(() => {
    if (selected) untrack(() => reveal(selected));
  });
  // a new selection: no zoom or resize follows, so the copy is placed here, then it pops up
  $effect(() => {
    const el = lift;
    if (!el) return;
    untrack(() => {
      sizeOnScreen();
      if (morphing || reduced()) return;
      const { e, f } = el.transform.baseVal[0].matrix;
      el.animate([{ transform: 'none' }, { transform: `translate(${e}px, ${f}px)` }], {
        duration: 160,
        easing: 'cubic-bezier(0.2, 1.4, 0.4, 1)',
      });
    });
  });

  export function resetView() {
    select(svg)
      .transition()
      .duration(reduced() ? 0 : 400)
      .call(z.transform, zoomIdentity);
  }

  const regionId = (e: Event) =>
    (e.target as Element).closest?.<SVGElement>('[data-id]')?.dataset.id ?? null;
  const propsOf = (id: string) => scene.regions.find((r) => r.id === id)?.p;

  // touch: a tooltip would stay behind the finger; the panel says the same
  let byKeyboard = !coarse;
  let byTouch = false;
  function onpointerover(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    const id = regionId(e);
    const p = id && propsOf(id);
    tip = id && p ? { id, x: e.clientX, y: e.clientY } : null;
  }
  function onpointermove(e: PointerEvent) {
    if (tip) tip = { ...tip, x: e.clientX, y: e.clientY };
  }
  let inMap = false; // keyboard focus was in the map when it last moved
  function onfocusin(e: FocusEvent) {
    inMap = true;
    const id = regionId(e);
    const p = id && propsOf(id);
    if (!id || !p) return;
    focusId = id;
    if (!byKeyboard || !(e.target as Element).matches(':focus-visible')) return;
    reveal(id); // before the tip: moving the camera hides it
    const r = (e.target as Element).getBoundingClientRect();
    tip = { id, x: r.left + r.width / 2, y: r.top };
  }
  // Double-click is read from the click count, with the id of the FIRST click: selecting can
  // open the side panel and move the map, so the second click may land on another shape.
  // Touch browsers may not count taps, so a second tap soon after and close by counts as well.
  let firstClick: string | null = null;
  let firstAt = 0;
  let firstPos = [0, 0];
  const isSecond = (e: MouseEvent) =>
    e.detail === 2 ||
    (byTouch &&
      !entry && // provinces do not open: two quick taps are two choices
      e.timeStamp - firstAt < 350 &&
      Math.hypot(e.clientX - firstPos[0], e.clientY - firstPos[1]) < 24);
  function onclick(e: MouseEvent) {
    const id = regionId(e);
    if (firstClick && isSecond(e)) {
      const first = firstClick;
      firstClick = null;
      return ondrill?.(first);
    }
    firstClick = id;
    firstAt = e.timeStamp;
    firstPos = [e.clientX, e.clientY];
    if (id) onselect(id);
  }
  // The panel opens beside the map and can now cover the clicked point: a second click that
  // lands outside the map still finishes the double-click instead of pressing what is there.
  function onwindowclick(e: MouseEvent) {
    if (!firstClick || !isSecond(e) || svg.contains(e.target as Node)) return;
    if (e.timeStamp - firstAt > 800) return;
    e.preventDefault();
    e.stopPropagation();
    const id = firstClick;
    firstClick = null;
    ondrill?.(id);
  }

  function move(step: number) {
    const i = order.findIndex((p) => p.id === tabStop);
    const next = order[(i + step + order.length) % order.length];
    focusId = next.id;
    svg.querySelector<SVGPathElement>(`path.region[data-id="${next.id}"]`)?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    const id = regionId(e);
    if (e.key === 'Backspace') {
      e.preventDefault();
      return onup?.();
    }
    if ((e.key === '+' || e.key === '=' || e.key === '-') && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      return zoomBy(e.key === '-' ? 1 / 1.6 : 1.6);
    }
    if (!id) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      ondrill?.(id);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onselect(id);
    } else if (e.key in KEY_STATUS && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      if (!onstatus) return;
      onstatus(id, KEY_STATUS[e.key]);
    }
  }
</script>

<svelte:window
  onclickcapture={onwindowclick}
  onkeydowncapture={() => (byKeyboard = true)}
  onpointerdowncapture={(e) => {
    byTouch = e.pointerType === 'touch';
    byKeyboard = !byTouch;
  }}
/>

<div class="map">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (events delegated from the focusable region paths) -->
  <svg
    bind:this={svg}
    {@attach zoomable}
    viewBox="0 0 {WIDTH} {scene.height}"
    role="group"
    aria-label={label}
    class={{ morphing }}
    {onpointerover}
    {onpointermove}
    onpointerleave={() => (tip = null)}
    {onclick}
    {onkeydown}
    {onfocusin}
    onfocusout={(e) => {
      tip = null;
      // focus moving to another element leaves the map; a removed path (level change) does not
      if (e.relatedTarget) inMap = svg.contains(e.relatedTarget as Node);
    }}
  >
    <defs>
      <pattern
        id="want-hatch"
        patternUnits="userSpaceOnUse"
        width="4"
        height="4"
        patternTransform="rotate(45)"
      >
        <rect width="4" height="4" fill="var(--map-want)" />
        <line x1="0" y1="0" x2="0" y2="4" stroke="var(--map-want-stripe)" stroke-width="1.5" />
      </pattern>
    </defs>
    <g bind:this={camera}>
      {#if scene.sphere}<path class="sphere" d={scene.sphere} />{/if}
      {#each scene.regions as r (r.id)}
        <path
          class={['region', fillOf(r.id), { selected: r.id === selected }]}
          d={r.d}
          data-id={r.id}
          role="button"
          tabindex={r.id === tabStop ? 0 : -1}
          aria-label={describe(r.id, r.p)}
          aria-current={r.id === selected ? 'true' : undefined}
        />
      {/each}
      {#if display !== 'color'}
        <g class="masks" aria-hidden="true">
          {#each scene.regions as r, i (r.id)}
            {#each drawn(r, maskOf(r.id)) as q (q.i)}
              {@render masked(`${uid}-m${i}-${q.i}`, q.d, q.m, q.rect, sharp.has(`${r.id}/${q.i}`))}
            {/each}
          {/each}
        </g>
      {/if}
      <path class={['borders', { country: !entry }]} d={scene.borders} />
      <path class="outline" d={scene.outline} />
      {#each scene.regions as r (r.id)}
        {#if r.small}
          <circle class="hit" data-id={r.id} cx={r.c[0]} cy={r.c[1]} r="0" />
        {/if}
      {/each}
      {#if scene.inset}
        {const inset = $derived(scene.inset)}
        <g class="inset" aria-hidden="true">
          <rect
            class="shadow"
            x={inset.x + 4}
            y={inset.y + 4}
            width={inset.size}
            height={inset.size}
            rx="14"
          />
          <rect
            class="card"
            x={inset.x}
            y={inset.y}
            width={inset.size}
            height={inset.size}
            rx="14"
          />
          <text
            x={inset.x + inset.size * 0.04}
            y={inset.y + inset.size * 0.1}
            font-size={inset.size * 0.075}
          >
            {inset.label[i18n.locale]}
          </text>
          {#each inset.regions as r (r.id)}
            <path
              class={['copy', fillOf(r.id), { selected: r.id === selected }]}
              d={r.d}
              data-id={r.id}
            />
          {/each}
          {#if display !== 'color'}
            <g class="masks">
              {#each inset.regions as r, i (r.id)}
                {#each drawn(r, maskOf(r.id)) as q (q.i)}
                  {@render masked(`${uid}-i${i}-${q.i}`, q.d, q.m, q.rect, false)}
                {/each}
              {/each}
            </g>
            {#each inset.regions as r (r.id)}
              {#if shows(r.id)}<path
                  class={['copy-edge', { selected: r.id === selected }]}
                  d={r.d}
                />{/if}
            {/each}
          {/if}
        </g>
      {/if}
      {#each scene.regions as r (r.id)}
        {#if r.id === tip?.id && r.id !== selected}<path class="halo" d={r.d} /><path
            class="ring"
            d={r.d}
          />{/if}
        {#if r.id === selected}
          <!-- a copy on top: clicks, focus and labels stay on the real path -->
          <g class="picked" aria-hidden="true">
            <path class="under" d={r.d} />
            <g class="lift" bind:this={lift}>
              <path class="rim" d={r.d} />
              <path class={['top', fillOf(r.id)]} d={r.d} />
              {#each drawn(r, shows(r.id)) as q (q.i)}
                {@render masked(`${uid}-l-${q.i}`, q.d, q.m, q.rect, sharp.has(`${r.id}/${q.i}`))}
              {/each}
              <path class="selection" d={r.d} />
            </g>
          </g>
        {/if}
      {/each}
    </g>
  </svg>
  {#snippet masked(
    id: string,
    d: string,
    m: PlacePhotos['photos'][number],
    rect: MaskRect,
    hi: boolean,
  )}
    <clipPath {id}><path {d} /></clipPath>
    <!-- the clip is on the group, so a rotation turns the photo, not the shape -->
    <g clip-path="url(#{id})">
      <image
        x={rect.x}
        y={rect.y}
        width={rect.w}
        height={rect.h}
        preserveAspectRatio="none"
        transform={m.rotation ? `rotate(${m.rotation} ${rect.cx} ${rect.cy})` : undefined}
        data-variant={hi ? 'display' : 'thumb'}
        {@attach photoSrc(m.photoId, hi ? 'display' : 'thumb')}
      />
    </g>
  {/snippet}
  {#if stampAt}
    {#key stampAt.n}
      <Stamp {...stampAt} ondone={() => (stampAt = null)} />
    {/key}
  {/if}
  <div class="zoom">
    <button
      type="button"
      class="btn btn-icon"
      onclick={() => zoomBy(1.6)}
      aria-label={t('map.zoomIn')}
      title={t('map.zoomIn')}
    >
      <Plus size={20} aria-hidden="true" />
    </button>
    <button
      type="button"
      class="btn btn-icon"
      onclick={() => zoomBy(1 / 1.6)}
      aria-label={t('map.zoomOut')}
      title={t('map.zoomOut')}
    >
      <Minus size={20} aria-hidden="true" />
    </button>
  </div>
  {#if tip && !morphing}
    <div class="tip" role="presentation" style:left="{tip.x}px" style:top="{tip.y}px">
      {tipText}
    </div>
  {/if}
</div>

<style>
  .map {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    /* plain: a patterned sea repaints under every zoom frame (mask-perf drill) */
    background: var(--map-water);
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
    touch-action: none;
  }
  .zoom {
    position: absolute;
    right: var(--space-4);
    top: var(--map-zoom-top, auto);
    bottom: var(--map-zoom-bottom, var(--space-4));
    display: grid;
    gap: var(--space-2);
  }
  .sphere {
    fill: var(--map-water);
  }
  .region,
  .copy,
  .top {
    fill: var(--map-none);
    cursor: pointer;
    outline: none;
  }
  .copy.visited,
  .top.visited,
  .region.visited {
    fill: var(--map-visited);
  }
  .copy.lived,
  .top.lived,
  .region.lived {
    fill: var(--map-lived);
  }
  .copy.want,
  .top.want,
  .region.want {
    fill: url(#want-hatch);
  }
  /* dashed so focus stays distinguishable from the (solid) selection outline */
  .region:focus-visible {
    stroke: var(--primary);
    stroke-width: 3;
    stroke-dasharray: 4 3;
    vector-effect: non-scaling-stroke;
  }
  .borders,
  .outline,
  .halo,
  .selection {
    fill: none;
    pointer-events: none;
    vector-effect: non-scaling-stroke;
    stroke-linejoin: round;
  }
  .borders {
    stroke: var(--map-border);
    stroke-width: 0.75;
  }
  .borders.country,
  .outline {
    stroke: var(--map-country-border);
    stroke-width: 0.5; /* 1px doubles raster time on every zoom frame (mask-perf drill) */
  }
  /* white under the ink line, so the outline shows on every fill (ink on lived alone is 2.3:1) */
  .halo {
    stroke: var(--surface);
    stroke-width: 6;
  }
  .selection {
    stroke: var(--ink);
    stroke-width: 1.5;
  }
  /* the lifted copy covers the focus line of its own place */
  .region.selected:focus-visible ~ .picked .selection {
    stroke: var(--primary);
    stroke-width: 3;
    stroke-dasharray: 4 3;
  }
  /* the lifted copy: its ink shadow stays at the place itself, a white rim keeps the outline
     readable on every fill */
  .picked {
    pointer-events: none;
  }
  .under,
  .rim {
    stroke-width: var(--rim);
    vector-effect: non-scaling-stroke;
    stroke-linejoin: round;
  }
  .under {
    fill: var(--ink);
    stroke: var(--ink);
  }
  .rim {
    fill: var(--surface);
    stroke: var(--surface);
  }
  .masks {
    pointer-events: none;
    transition: opacity 150ms;
  }
  .morphing .masks {
    opacity: 0;
    transition: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .masks {
      transition: none;
    }
  }
  /* hover/focus: one outline drawn above the region (and its photo) instead of a filter on every path */
  .ring {
    fill: none;
    pointer-events: none;
    stroke: var(--ink);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
    stroke-linejoin: round;
  }
  .inset .copy-edge {
    fill: none;
    pointer-events: none;
    stroke: var(--map-border);
    stroke-width: 0.75;
    vector-effect: non-scaling-stroke;
  }
  .inset .copy-edge.selected {
    stroke: var(--ink);
    stroke-width: 2.5;
  }
  .morphing .ring,
  .morphing .halo,
  .morphing .borders,
  .morphing .outline,
  .morphing .hit,
  .morphing .inset,
  .morphing .picked {
    visibility: hidden;
  }
  /* the inset is a postcard: ink outline + flat offset shadow, like the cards around the map */
  .inset rect {
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
  .inset .card {
    fill: var(--map-water);
    stroke: var(--ink);
  }
  .inset .shadow {
    fill: var(--ink);
  }
  .inset text {
    fill: var(--ink);
    font-family: var(--font-head);
    font-weight: 600;
  }
  .inset .copy {
    stroke: var(--map-border);
    stroke-width: 0.75;
    vector-effect: non-scaling-stroke;
  }
  .inset .copy.selected {
    stroke: var(--ink);
    stroke-width: 2.5;
  }
  .hit {
    fill: transparent;
    cursor: pointer;
  }
  .tip {
    position: fixed;
    z-index: 10;
    transform: translate(-50%, calc(-100% - 12px));
    pointer-events: none;
    background: var(--ink);
    color: var(--on-primary);
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-pill);
    font-size: 14px;
    max-width: min(320px, 90vw);
  }
</style>
