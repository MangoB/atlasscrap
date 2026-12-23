<script lang="ts">
  // Choose photos for a place (its trips' photos, or a new upload) and position them inside the
  // place's shape, up to four as a collage (AC-K2–K7). Nothing is written until Save; a cancelled upload is deleted again.
  import { select } from 'd3-selection';
  import { zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
  import Columns from '@lucide/svelte/icons/columns-2';
  import Grid from '@lucide/svelte/icons/layout-grid';
  import Plus from '@lucide/svelte/icons/plus';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import RotateCw from '@lucide/svelte/icons/rotate-cw';
  import Rows from '@lucide/svelte/icons/rows-2';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Upload from '@lucide/svelte/icons/upload';
  import { onDestroy, untrack } from 'svelte';
  import {
    db,
    isLive,
    type CollageLayout,
    type Photo,
    type RegionMask,
    type Trip,
  } from '../../lib/db/schema';
  import { live } from '../../lib/db/live.svelte';
  import {
    addRegionPhoto,
    discardRegionPhoto,
    PhotoGoneError,
    PhotoLimitError,
    setMask,
  } from '../../lib/db/services';
  import { parentOf } from '../../lib/geo/regions';
  import type { CountryEntry, RegionFeature } from '../../lib/geo/load';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { displayYear } from '../../lib/dates';
  import { prefs } from '../prefs.svelte';
  import {
    clampMask,
    maskRect,
    MAX_SCALE,
    poseFromZoom,
    RESET,
    turn,
    zoomFromPose,
    type MaskPose,
  } from '../../lib/mask/math';
  import { pieces, wider, type Piece } from '../../lib/mask/collage';
  import { MAX_PHOTOS, photosOf, toMask } from '../../lib/mask/photos';
  import { fitShape } from '../../lib/mask/shape';
  import { createPhotoQueue } from '../../lib/photos/queue';
  import { compareTrips, defaultTitle } from '../../lib/trips';
  import { photoSrc } from '../photos/photoSrc';
  import { showToast } from '../components/toast.svelte';
  import { ensurePersisted } from '../storage';

  interface Props {
    regionId: string;
    place: string; // display name
    feature: RegionFeature;
    entry: CountryEntry | undefined; // the level's projection (undefined = world)
    current: RegionMask | undefined;
    start: 'pick' | 'add' | 'edit'; // pick: replace the only photo (or choose the first)
    onclose: () => void;
  }
  let { regionId, place, feature, entry, current, start, onclose }: Props = $props();

  const uid = $props.id();
  const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';
  const S = 480; // editor stage, viewBox units
  const shape = $derived(fitShape(entry, feature, S, 28));
  // the stage is centred on the shape's bounding box: a zoom transform is then the pose itself
  const centre = $derived([
    (shape.b[0][0] + shape.b[1][0]) / 2,
    (shape.b[0][1] + shape.b[1][1]) / 2,
  ]);

  const LAYOUTS = [
    ['cols', Columns],
    ['rows', Rows],
    ['grid', Grid],
  ] as const;

  let dialog: HTMLDialogElement;
  // svelte-ignore state_referenced_locally (the dialog opens on one step; later steps are user moves)
  let step = $state<'pick' | 'edit' | 'confirm'>(start === 'edit' ? 'edit' : 'pick');
  // the photos in the shape; the active one is moved, zoomed and turned
  let items = $state.raw<{ photo: Photo; pose: MaskPose }[]>([]);
  let active = $state(0);
  // svelte-ignore state_referenced_locally (as above)
  let adding = $state(start === 'add'); // what a picked photo does: join, or replace the active one
  // svelte-ignore state_referenced_locally (as above)
  let layout = $state<CollageLayout>(current?.collage?.layout ?? 'grid');
  const parts = $derived(
    items.length > 1 ? pieces(shape.rings, layout, items.length) : [shape as Piece],
  );
  // 'grid' cuts two photos across the longer side
  const shownLayout = $derived(
    layout !== 'grid' || items.length > 2 ? layout : wider(shape.b) ? 'cols' : 'rows',
  );
  const chosen = $derived(items[active]?.photo ?? null);
  const uploaded: string[] = []; // place photos uploaded in this dialog
  let busy = $state(false);
  let message = $state(''); // an error
  let progress = $state(''); // work in progress, not an error

  // ---- photos of this place's trips (a country also lists its provinces' trips) ----
  const trips = live(
    () => regionId,
    async () =>
      (await db.trips.toArray())
        .filter(
          (r): r is Trip =>
            isLive<Trip>(r) &&
            r.regionIds.some((id) => id === regionId || parentOf(id) === regionId),
        )
        .toSorted(compareTrips),
  );
  const photos = live(
    () => (trips.current ?? []).map((t) => t.id).join(),
    async () => {
      const ids = (trips.current ?? []).map((t) => t.id);
      const rows = ids.length ? await db.photos.where('tripId').anyOf(ids).toArray() : [];
      // the place's own photos may be in no trip
      const own = current ? await db.photos.bulkGet(photosOf(current).map((m) => m.photoId)) : [];
      return [...new Map([...rows, ...own].map((r) => [r?.id, r])).values()].filter(
        (p): p is Photo => isLive<Photo>(p),
      );
    },
  );
  const groups = $derived.by(() => {
    const list = photos.current ?? [];
    const byTrip = (trips.current ?? []).map((trip) => ({
      key: trip.id,
      title: trip.title || defaultTitle([place], displayYear(trip.year, i18n.locale, prefs.era)),
      photos: list.filter((p) => p.tripId === trip.id).toSorted((a, b) => a.order - b.order),
      cover: trip.coverPhotoId,
    }));
    const loose = list.filter((p) => !p.tripId);
    return [
      ...(loose.length
        ? [{ key: 'none', title: t('picker.noTrip'), photos: loose, cover: undefined }]
        : []),
      ...byTrip.filter((g) => g.photos.length),
    ];
  });

  const inUse = (id: string) => items.some((it) => it.photo.id === id);

  // once on open: a later change of `current` (another tab) must not reset unsaved edits
  $effect(() =>
    untrack(() => {
      dialog.showModal();
      if (current) loading = load(current);
    }),
  );

  let loading: Promise<void> | undefined; // the photos already there
  async function load(from: RegionMask) {
    const list = photosOf(from);
    const found = await db.photos.bulkGet(list.map((m) => m.photoId));
    items = list.flatMap((pose, i) => {
      const photo = found[i];
      return isLive<Photo>(photo) ? [{ photo, pose }] : []; // a missing photo leaves the collage
    });
    if (!items.length) {
      adding = false;
      step = 'pick';
    } else if (step === 'edit') toStage();
  }
  // the button that led here is gone: start on the stage (AC-K6)
  const toStage = () => requestAnimationFrame(() => stage?.focus());

  /** A photo was picked: it joins the others or takes the active one's place. */
  async function pick(photo: Photo) {
    await loading;
    message = '';
    const at = adding ? items.length : active;
    if (items[at]?.photo.id !== photo.id)
      items = [...items.slice(0, at), { photo, pose: { ...RESET } }, ...items.slice(at + 1)];
    active = at;
    adding = false;
    step = 'edit';
    toStage();
  }
  function choose(add: boolean) {
    adding = add;
    step = 'pick';
    const id = add ? '' : chosen?.id;
    requestAnimationFrame(() =>
      (
        dialog.querySelector<HTMLElement>(`button[data-photo="${id}"]`) ??
        dialog.querySelector<HTMLElement>('.upload input')
      )?.focus(),
    );
  }
  function activate(i: number) {
    active = i;
    syncZoom();
  }
  function takeOut() {
    items = items.filter((_, i) => i !== active);
    activate(Math.min(active, items.length - 1));
    toStage();
  }

  // ---- upload: the same pipeline as trip photos (HEIC, size limits, EXIF stripped) ----
  let queue: ReturnType<typeof createPhotoQueue> | null = null;
  async function onfile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    busy = true;
    message = '';
    progress = t('picker.processing');
    try {
      queue ??= createPhotoQueue();
      const r = await queue.process(file);
      if (!r.ok) {
        message = t(`photos.err.${r.code}`);
        return;
      }
      const id = await addRegionPhoto(r.photo);
      uploaded.push(id);
      const p = await db.photos.get(id);
      if (isLive<Photo>(p)) await pick(p);
    } catch (err) {
      message = t(err instanceof PhotoLimitError ? 'photos.err.limit' : 'photos.err.save-failed');
    } finally {
      busy = false;
      progress = '';
    }
  }

  // ---- editor: d3-zoom gives drag, wheel and pinch; constrain keeps the photo covering the shape ----
  let stage: SVGSVGElement | undefined = $state();
  let z: ZoomBehavior<SVGSVGElement, unknown> | undefined;
  const aspect = $derived(chosen ? { w: chosen.width, h: chosen.height } : { w: 1, h: 1 });
  // the active photo's piece of the shape, and its middle on the stage
  const piece = $derived(parts[active] ?? shape);
  const origin = $derived([
    (piece.b[0][0] + piece.b[1][0]) / 2 - centre[0],
    (piece.b[0][1] + piece.b[1][1]) / 2 - centre[1],
  ] as [number, number]);
  const pose = $derived(clampMask(piece.b, aspect, items[active]?.pose ?? RESET));
  const setPose = (p: MaskPose) =>
    (items = items.map((it, i) => (i === active ? { ...it, pose: p } : it)));
  const toTransform = (p: MaskPose) => {
    const v = zoomFromPose(p, piece.b);
    return zoomIdentity.translate(v.x + origin[0], v.y + origin[1]).scale(v.k);
  };
  // zooming and dragging keep the rotation
  const posed = (tr: { k: number; x: number; y: number }) =>
    clampMask(piece.b, aspect, {
      ...poseFromZoom({ k: tr.k, x: tr.x - origin[0], y: tr.y - origin[1] }, piece.b),
      rotation: pose.rotation,
    });
  // after another photo, piece or layout: the zoom behaviour starts from that photo's own pose
  const syncZoom = () => by((zb, s) => zb.transform(s, toTransform(pose)));
  // set up once per stage: reading pose here would re-run it on every zoom event
  const zoomable = (el: SVGSVGElement) => untrack(() => setupZoom(el));
  function setupZoom(el: SVGSVGElement) {
    z = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, MAX_SCALE])
      .constrain((tr) => toTransform(posed(tr)))
      .on('zoom', (e) => setPose(posed(e.transform)));
    select(el).call(z).on('dblclick.zoom', null);
    z.transform(select(el), toTransform(pose));
    return () => {
      select(el).on('.zoom', null);
    };
  }
  const rotation = $derived(pose.rotation ?? 0);
  const by = (fn: (zb: ZoomBehavior<SVGSVGElement, unknown>, s: ReturnType<typeof sel>) => void) =>
    z && stage && fn(z, sel(stage));
  const sel = (el: SVGSVGElement) => select(el);
  function nudge(dx: number, dy: number) {
    const next = clampMask(piece.b, aspect, {
      ...pose,
      offsetX: pose.offsetX + dx,
      offsetY: pose.offsetY + dy,
    });
    by((zb, s) => zb.transform(s, toTransform(next)));
  }
  const zoomBy = (f: number) => by((zb, s) => zb.scaleBy(s, f, origin));
  const zoomTo = (k: number) => by((zb, s) => zb.scaleTo(s, k, origin));
  function rotateTo(deg: number) {
    setPose(clampMask(piece.b, aspect, { ...pose, rotation: deg }));
    syncZoom();
  }
  const rotateBy = (deg: number) => rotateTo(turn(pose.rotation, deg));
  function reset() {
    setPose({ ...RESET });
    syncZoom();
  }
  function onstagekey(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.02;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (e.key in moves) nudge(...moves[e.key]);
    else if (e.key === '+' || e.key === '=') zoomBy(1.1);
    else if (e.key === '-') zoomBy(1 / 1.1);
    else if (e.key === '[') rotateBy(-5);
    else if (e.key === ']') rotateBy(5);
    else if (e.key === '0') reset();
    else return;
    e.preventDefault();
  }

  async function save(confirmed = false) {
    // a photo that belongs to no trip is deleted once it leaves the place: ask first (AC-K8)
    if (!confirmed && current) {
      const gone = photosOf(current).filter((m) => !items.some((it) => it.photo.id === m.photoId));
      const old = await db.photos.bulkGet(gone.map((m) => m.photoId));
      if (old.some((p) => isLive<Photo>(p) && !p.tripId)) {
        step = 'confirm';
        return;
      }
    }
    busy = true;
    try {
      const list = items.map(({ photo, pose }, i) => ({
        photoId: photo.id,
        ...clampMask(parts[i].b, { w: photo.width, h: photo.height }, pose),
      }));
      const mask = toMask(list, layout);
      if (!mask) return;
      await setMask(regionId, mask);
      ensurePersisted();
      showToast(t('mask.saved', { place }));
      close();
    } catch (err) {
      step = 'edit';
      if (err instanceof PhotoGoneError) await dropGone();
      message = t(
        err instanceof PhotoGoneError
          ? items.length
            ? 'mask.someGone'
            : 'mask.gone'
          : 'mask.failed',
      );
    } finally {
      busy = false;
    }
  }

  /** Leaves out photos deleted meanwhile (another tab); the others keep their place in the editor. */
  async function dropGone() {
    const found = await db.photos.bulkGet(items.map((it) => it.photo.id)).catch(() => []);
    items = items.filter((_, i) => isLive<Photo>(found[i]));
    activate(0); // also hands its position to the zoom behaviour
    adding = false;
    if (items.length) toStage();
    else step = 'pick';
  }

  const close = () => dialog.close();
  function onclosed() {
    // deleted only if no mask or trip uses it, so a saved upload stays
    for (const id of uploaded.splice(0)) discardRegionPhoto(id).catch(() => {});
    onclose();
  }
  onDestroy(() => queue?.dispose());
</script>

<dialog
  bind:this={dialog}
  class="mask-dialog"
  aria-labelledby="{uid}-title"
  onclose={onclosed}
  onkeydown={(e) => e.stopPropagation()}
>
  {#if step === 'pick'}
    <h2 id="{uid}-title">{t('picker.title', { place })}</h2>
    <p class="hint">{t('mask.chooseHint')}</p>
    <div class="grid">
      <label class="tile upload">
        <input type="file" accept={ACCEPT} onchange={onfile} disabled={busy} />
        <Upload size={24} aria-hidden="true" />
        <span>{t('picker.upload')}</span>
      </label>
    </div>
    <p class="hint small">{t('picker.uploadHint', { place })}</p>
    {#each groups as g (g.key)}
      <h3>{g.title}</h3>
      <ul class="grid">
        {#each g.photos as p, i (p.id)}
          {const cover = $derived(g.key !== 'none' && p.id === (g.cover ?? g.photos[0].id))}
          <li class="tile">
            <button
              data-photo={p.id}
              class={{ current: inUse(p.id) }}
              aria-current={inUse(p.id) ? 'true' : undefined}
              disabled={busy}
              onclick={() => pick(p)}
            >
              <img
                alt={[
                  g.key === 'none'
                    ? p.caption || t('picker.altLoose', { n: i + 1 })
                    : t('picker.alt', { n: i + 1, trip: g.title }),
                  cover ? t('picker.cover') : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                {@attach photoSrc(p.id, 'thumb')}
              />
            </button>
            {#if inUse(p.id)}<span class="badge">{t('picker.inUse')}</span>{/if}
            {#if cover}<span class="badge cover" aria-hidden="true">★</span>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      {#if photos.current}<p class="hint">{t('picker.empty')}</p>{/if}
    {/each}
    <p class="progress" role="status">{progress}</p>
    <p class="msg" role="alert">{message}</p>
    <div class="dialog-actions">
      {#if items.length}
        <button
          class="btn back"
          disabled={busy}
          onclick={() => {
            step = 'edit';
            toStage();
          }}
        >
          {t('picker.back')}
        </button>
      {/if}
      <button class="btn" onclick={close}>{t('common.cancel')}</button>
    </div>
  {:else if step === 'edit' && chosen}
    <h2 id="{uid}-title">{t('editor.title', { place })}</h2>
    <div class="top">
      <p class="hint" id="{uid}-hint">
        {t('editor.hint')}
        <span class="keys">· {t('editor.keys')}</span>
      </p>
      <button class="btn" onclick={reset}>{t('editor.reset')}</button>
    </div>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (a focusable stage: keys move and zoom the photo) -->
    <svg
      bind:this={stage}
      {@attach zoomable}
      class="stage"
      viewBox="{-S / 2} {-S / 2} {S} {S}"
      role="application"
      aria-label={t('editor.stage')}
      aria-roledescription={t('editor.stageRole')}
      aria-describedby="{uid}-hint"
      tabindex="0"
      onkeydown={onstagekey}
    >
      <g transform="translate({-centre[0]} {-centre[1]})">
        {#each items as it, i (`${i}/${it.photo.id}`)}
          {const id = $derived(it.photo.id)}
          {const size = $derived({ w: it.photo.width, h: it.photo.height })}
          {const rect = $derived(maskRect(parts[i].b, size, it.pose))}
          {const on = $derived(i === active)}
          <clipPath id="{uid}-clip{i}"><path d={parts[i].d} /></clipPath>
          {#if rect}
            {const at = $derived({
              x: rect.x,
              y: rect.y,
              width: rect.w,
              height: rect.h,
              preserveAspectRatio: 'none',
              transform: `rotate(${it.pose.rotation ?? 0} ${rect.cx} ${rect.cy})`,
            })}
            {#if on}<image class="outside" {...at} {@attach photoSrc(id, 'display')} />{/if}
            <!-- svelte-ignore a11y_no_static_element_interactions (a shortcut: the photo row below does the same for keyboards) -->
            <g
              clip-path="url(#{uid}-clip{i})"
              onpointerdown={(e) => e.isPrimary && !on && activate(i)}
            >
              <image {...at} {@attach photoSrc(id, 'display')} />
            </g>
          {/if}
        {/each}
        <path class="edge" d={shape.d} />
        {#if items.length > 1}<path class="edge on" d={piece.d} />{/if}
      </g>
    </svg>
    <div class="photos">
      <ul aria-label={t('editor.photos')}>
        {#each items as it, i (`${i}/${it.photo.id}`)}
          {const id = $derived(it.photo.id)}
          <li>
            <button
              class={['pic', { current: i === active }]}
              aria-label={t('editor.photo', { n: i + 1 })}
              aria-pressed={i === active}
              onclick={() => activate(i)}
            >
              <img alt="" {@attach photoSrc(id, 'thumb')} />
            </button>
          </li>
        {/each}
      </ul>
      {#if items.length < MAX_PHOTOS}
        <button
          class={['btn', { 'btn-icon': items.length > 1 }]}
          onclick={() => choose(true)}
          aria-label={t('mask.add')}
          title={t('mask.add')}
        >
          <Plus size={16} aria-hidden="true" />{#if items.length < 2}{t('mask.add')}{/if}
        </button>
      {/if}
      {#if items.length > 1}
        <button
          class="btn btn-icon"
          onclick={takeOut}
          aria-label={t('editor.takeOut', { n: active + 1 })}
          title={t('editor.takeOut', { n: active + 1 })}
        >
          <Trash2 size={18} aria-hidden="true" />
        </button>
        <div class="layouts" role="group" aria-label={t('editor.layout')}>
          {#each items.length > 2 ? LAYOUTS : LAYOUTS.slice(0, 2) as [id, Icon] (id)}
            <button
              class="btn btn-icon"
              aria-pressed={id === shownLayout}
              onclick={() => {
                layout = id;
                syncZoom();
              }}
              aria-label={t(`editor.layout.${id}`)}
              title={t(`editor.layout.${id}`)}
            >
              <Icon size={18} aria-hidden="true" />
            </button>
          {/each}
        </div>
      {/if}
    </div>
    <div class="zoom">
      <button
        class="btn btn-icon"
        onclick={() => zoomBy(1 / 1.25)}
        aria-label={t('editor.zoomOut')}
      >
        −
      </button>
      <label>
        <span class="visually-hidden">{t('editor.zoom')}</span>
        <input
          type="range"
          min="100"
          max={MAX_SCALE * 100}
          step="10"
          value={Math.round(pose.scale * 100)}
          aria-valuetext="{Math.round(pose.scale * 100)}%"
          oninput={(e) => zoomTo(Number(e.currentTarget.value) / 100)}
        />
      </label>
      <button class="btn btn-icon" onclick={() => zoomBy(1.25)} aria-label={t('editor.zoomIn')}>
        +
      </button>
      <output class="pct" aria-live="polite">{Math.round(pose.scale * 100)}%</output>
    </div>
    <div class="zoom">
      <button
        class="btn btn-icon"
        onclick={() => rotateBy(-90)}
        aria-label={t('editor.rotateLeft')}
        title={t('editor.rotateLeft')}
      >
        <RotateCcw size={18} aria-hidden="true" />
      </button>
      <label>
        <span class="visually-hidden">{t('editor.rotate')}</span>
        <input
          type="range"
          min="-180"
          max="180"
          step="1"
          value={Math.round(rotation)}
          aria-valuetext="{Math.round(rotation)}°"
          oninput={(e) => rotateTo(Number(e.currentTarget.value))}
        />
      </label>
      <button
        class="btn btn-icon"
        onclick={() => rotateBy(90)}
        aria-label={t('editor.rotateRight')}
        title={t('editor.rotateRight')}
      >
        <RotateCw size={18} aria-hidden="true" />
      </button>
      <output class="pct" aria-live="polite">{Math.round(rotation)}°</output>
    </div>
    <p class="msg" role="alert">{message}</p>
    <div class="dialog-actions">
      <button class="btn back" onclick={() => choose(false)}>{t('editor.back')}</button>
      <button class="btn" onclick={close}>{t('common.cancel')}</button>
      <button class="btn btn-primary" disabled={busy} onclick={() => save()}>
        {t('common.save')}
      </button>
    </div>
  {:else if step === 'confirm'}
    <h2 id="{uid}-title">{t('mask.replaceTitle')}</h2>
    <p>{t('mask.replaceBody')}</p>
    <div class="dialog-actions">
      <!-- svelte-ignore a11y_autofocus -->
      <button
        class="btn"
        autofocus
        onclick={() => {
          step = 'edit';
          toStage();
        }}
      >
        {t('common.cancel')}
      </button>
      <button class="btn btn-danger" disabled={busy} onclick={() => save(true)}>
        {t('mask.replaceConfirm')}
      </button>
    </div>
  {/if}
</dialog>

<style>
  .mask-dialog {
    width: min(560px, 100vw - 32px);
    max-height: calc(100dvh - 32px);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-2);
  }
  h2 {
    margin: 0 0 var(--space-2);
    font-size: 20px;
  }
  h3 {
    margin: var(--space-4) 0 var(--space-2);
    font-size: 15px;
  }
  .hint {
    margin: 0 0 var(--space-3);
    color: var(--muted);
  }
  .small {
    font-size: 13px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .tile {
    position: relative;
    aspect-ratio: 1;
  }
  .tile button {
    width: 100%;
    height: 100%;
    padding: 0;
    border: 2px solid transparent;
    border-radius: var(--radius);
    overflow: hidden;
    cursor: pointer;
    background: var(--line);
  }
  .tile button.current {
    border-color: var(--primary);
  }
  .tile img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .badge {
    position: absolute;
    left: 4px;
    bottom: 4px;
    padding: 0 var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--primary);
    color: #fff;
    font-size: 12px;
  }
  .upload {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: var(--space-1);
    border: 2px dashed var(--control-border);
    border-radius: var(--radius);
    cursor: pointer;
    text-align: center;
    font-size: 13px;
    padding: var(--space-2);
  }
  .upload:focus-within {
    outline: 2px solid var(--primary);
  }
  .upload input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .stage {
    display: block;
    width: 100%;
    aspect-ratio: 1;
    /* the controls and Save stay in view; on a phone held sideways the dialog scrolls instead */
    max-height: max(200px, min(60dvh, 100dvh - 426px));
    background: var(--map-water);
    border-radius: var(--radius);
    cursor: grab;
    touch-action: none;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }
  .top .hint {
    margin: 0;
  }
  .top .btn {
    flex: none;
  }
  @media (pointer: coarse) {
    .keys {
      display: none;
    }
  }
  .stage:focus-visible {
    outline: 3px solid var(--primary);
  }
  .outside {
    pointer-events: none; /* it lies over the other pieces */
    opacity: 0.3;
  }
  .edge {
    fill: none;
    stroke: var(--ink);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
  }
  .edge.on {
    stroke: var(--primary);
    stroke-width: 3;
  }
  .photos,
  .photos ul,
  .layouts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .photos {
    margin-top: var(--space-3);
  }
  .layouts {
    margin-left: auto;
  }
  .layouts [aria-pressed='true'] {
    background: var(--primary);
    color: #fff;
  }
  .pic {
    display: block;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 2px solid var(--control-border);
    border-radius: var(--radius);
    overflow: hidden;
    cursor: pointer;
    background: var(--line);
  }
  .pic.current {
    border: 3px solid var(--primary);
  }
  .pic img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-3);
  }
  .zoom .btn {
    flex: none;
  }
  .zoom label {
    flex: 1;
    display: flex;
  }
  .zoom input {
    flex: 1;
  }
  .msg {
    min-height: 1.4em;
    margin: var(--space-2) 0;
    color: var(--danger);
  }
  .dialog-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: end;
    gap: var(--space-2);
  }
  .dialog-actions .btn {
    white-space: nowrap;
  }
  .back {
    margin-right: auto;
  }
  .progress {
    margin: var(--space-2) 0 0;
    color: var(--muted);
  }
  .progress:empty {
    display: none;
  }
  .pct {
    min-width: 5ch;
    text-align: end;
    font-variant-numeric: tabular-nums;
  }
  .badge.cover {
    left: auto;
    right: 4px;
  }
  @media (max-width: 700px) {
    .mask-dialog {
      width: 100vw;
      max-width: 100vw;
      height: 100dvh;
      max-height: 100dvh;
      margin: 0;
      border-radius: 0;
    }
    /* the zoom and rotation rows stay in view above the buttons */
    .stage {
      max-height: max(200px, 100dvh - 366px);
    }
    /* four photos, their tools and the layouts fit one row at 390px */
    .photos,
    .photos ul,
    .layouts {
      gap: var(--space-1);
    }
    .pic {
      width: 36px;
      height: 36px;
    }
    .photos .btn-icon {
      width: 40px;
    }
    /* many photos: Cancel and Save stay in reach */
    .dialog-actions {
      position: sticky;
      bottom: 0;
      padding: var(--space-2) 0;
      background: var(--surface);
    }
  }
</style>
