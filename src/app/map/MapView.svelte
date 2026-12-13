<script lang="ts">
  import { geoPath } from 'd3-geo';
  import { select } from 'd3-selection';
  import 'd3-transition';
  import { zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
  import { untrack } from 'svelte';
  import type { Status } from '../../lib/db/schema';
  import { makeProjection, type CountryEntry, type Level } from '../../lib/geo/load';
  import { i18n, t } from '../../lib/i18n/index.svelte';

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
    onclose?: () => void;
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
    onclose,
  }: Props = $props();

  const WIDTH = 1000;
  const PAD = 16;
  const MIN_HIT = 6; // regions smaller than this (viewBox units) get a larger invisible hit circle
  const KEY_STATUS: Record<string, Status> = {
    '1': 'visited',
    '2': 'lived',
    '3': 'want',
    '0': 'none',
  };

  // Project once per level; zoom only moves the camera <g> (no re-projection, no state per frame).
  const scene = $derived.by(() => {
    const projection = makeProjection(entry);
    const subject = entry
      ? { type: 'FeatureCollection' as const, features: level.features }
      : { type: 'Sphere' as const };
    projection.fitWidth(WIDTH - 2 * PAD, subject);
    const path = geoPath(projection);
    const [[, y0], [, y1]] = path.bounds(subject);
    projection.translate([projection.translate()[0] + PAD, projection.translate()[1] - y0 + PAD]);
    const regions = level.features.map((f) => {
      const [[bx0, by0], [bx1, by1]] = path.bounds(f);
      const small = Math.max(bx1 - bx0, by1 - by0) < MIN_HIT;
      return { id: f.properties.id, p: f.properties, d: path(f) ?? '', small, c: path.centroid(f) };
    });
    return {
      height: y1 - y0 + 2 * PAD,
      sphere: entry ? null : path({ type: 'Sphere' }),
      regions,
      borders: path(level.borders) ?? '',
      outline: path(level.outline) ?? '',
    };
  });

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
      : (selected ?? order[0]?.id ?? null),
  );

  const nameOf = (p: { name_th: string; name_en: string }) =>
    i18n.locale === 'th' ? `${p.name_th} (${p.name_en})` : `${p.name_en} (${p.name_th})`;
  const describe = (id: string, p: { name_th: string; name_en: string }) =>
    `${nameOf(p)} · ${statusText ? statusText(id) : t(`status.${statusOf(id)}`)}`;

  let tip = $state<{ text: string; x: number; y: number } | null>(null);
  let svg: SVGSVGElement;
  let camera: SVGGElement;
  let z: ZoomBehavior<SVGSVGElement, unknown>;
  let hits: SVGCircleElement[] = [];

  function zoomable(el: SVGSVGElement) {
    z = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 40])
      .on('zoom', (e) => {
        camera.setAttribute('transform', e.transform.toString());
        for (const h of hits) h.setAttribute('r', String(MIN_HIT / 2 / e.transform.k));
        tip = null;
      });
    select(el).call(z).on('dblclick.zoom', null);
    return () => {
      select(el).on('.zoom', null);
    };
  }

  // New level: back to the full view, refresh the small-region hit list.
  $effect(() => {
    void scene;
    untrack(() => {
      if (z) z.transform(select(svg), zoomIdentity);
      hits = [...svg.querySelectorAll<SVGCircleElement>('circle.hit')];
    });
  });

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  export function resetView() {
    select(svg)
      .transition()
      .duration(reduced() ? 0 : 400)
      .call(z.transform, zoomIdentity);
  }

  const regionId = (e: Event) =>
    (e.target as Element).closest?.<SVGElement>('[data-id]')?.dataset.id ?? null;
  const propsOf = (id: string) => scene.regions.find((r) => r.id === id)?.p;

  function onpointerover(e: PointerEvent) {
    const id = regionId(e);
    const p = id && propsOf(id);
    tip = p ? { text: describe(id, p), x: e.clientX, y: e.clientY } : null;
  }
  function onpointermove(e: PointerEvent) {
    if (tip) tip = { ...tip, x: e.clientX, y: e.clientY };
  }
  function onfocusin(e: FocusEvent) {
    const id = regionId(e);
    const p = id && propsOf(id);
    if (!id || !p) return;
    focusId = id;
    const r = (e.target as Element).getBoundingClientRect();
    tip = { text: describe(id, p), x: r.left + r.width / 2, y: r.top };
  }
  function onclick(e: MouseEvent) {
    const id = regionId(e);
    if (id) onselect(id);
  }
  function ondblclick(e: MouseEvent) {
    const id = regionId(e);
    if (id) ondrill?.(id);
  }

  function move(step: number) {
    const i = order.findIndex((p) => p.id === tabStop);
    const next = order[(i + step + order.length) % order.length];
    focusId = next.id;
    svg.querySelector<SVGPathElement>(`path.region[data-id="${next.id}"]`)?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    const id = regionId(e);
    if (e.key === 'Escape') return onclose?.();
    if (e.key === 'Backspace') {
      e.preventDefault();
      return onup?.();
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
      const p = propsOf(id);
      if (p && tip) tip = { ...tip, text: describe(id, p) };
    }
  }
</script>

<div class="map">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (events delegated from the focusable region paths) -->
  <svg
    bind:this={svg}
    {@attach zoomable}
    viewBox="0 0 {WIDTH} {scene.height}"
    role="group"
    aria-label={label}
    {onpointerover}
    {onpointermove}
    onpointerleave={() => (tip = null)}
    {onclick}
    {ondblclick}
    {onkeydown}
    {onfocusin}
    onfocusout={() => (tip = null)}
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
        {@const status = statusOf(r.id)}
        <path
          class="region {status}"
          class:selected={r.id === selected}
          d={r.d}
          data-id={r.id}
          role="button"
          tabindex={r.id === tabStop ? 0 : -1}
          aria-label={describe(r.id, r.p)}
          aria-pressed={r.id === selected}
        />
      {/each}
      <path class="borders" class:country={!entry} d={scene.borders} />
      <path class="outline" d={scene.outline} />
      {#each scene.regions as r (r.id)}
        {#if r.small}
          <circle class="hit" data-id={r.id} cx={r.c[0]} cy={r.c[1]} r={MIN_HIT / 2} />
        {/if}
      {/each}
      {#each scene.regions as r (r.id)}
        {#if r.id === selected}<path class="selection" d={r.d} />{/if}
      {/each}
    </g>
  </svg>
  {#if tip}
    <div class="tip" role="presentation" style:left="{tip.x}px" style:top="{tip.y}px">
      {tip.text}
    </div>
  {/if}
</div>

<style>
  .map {
    position: relative;
    width: 100%;
    height: 100%;
    background: var(--map-water);
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
    touch-action: none;
  }
  .sphere {
    fill: var(--map-water);
  }
  .region {
    fill: var(--map-none);
    cursor: pointer;
    outline: none;
  }
  .region.visited {
    fill: var(--map-visited);
  }
  .region.lived {
    fill: var(--map-lived);
  }
  .region.want {
    fill: url(#want-hatch);
  }
  .region:hover {
    filter: brightness(0.92);
  }
  .region:focus-visible {
    stroke: var(--ink);
    stroke-width: 3;
    vector-effect: non-scaling-stroke;
  }
  .borders,
  .outline,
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
    stroke-width: 0.5;
  }
  .selection {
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
    color: #fff;
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-sm);
    font-size: 14px;
    white-space: nowrap;
  }
</style>
