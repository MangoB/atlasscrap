<script lang="ts">
  // Choose a photo for a place (its trips' photos, or a new upload) and position it inside the
  // place's shape (AC-K2–K7). Nothing is written until Save; a cancelled upload is deleted again.
  import { select } from 'd3-selection';
  import { zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import RotateCw from '@lucide/svelte/icons/rotate-cw';
  import Upload from '@lucide/svelte/icons/upload';
  import { onDestroy, untrack } from 'svelte';
  import { db, isLive, type Photo, type RegionMask, type Trip } from '../../lib/db/schema';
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
    start: 'pick' | 'edit';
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

  let dialog: HTMLDialogElement;
  // svelte-ignore state_referenced_locally (the dialog opens on one step; later steps are user moves)
  let step = $state<'pick' | 'edit' | 'confirm'>(start);
  let chosen = $state<Photo | null>(null);
  let pose = $state<MaskPose>({ ...RESET });
  let uploaded: string | null = null; // a place photo uploaded in this dialog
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
      const own = current ? await db.photos.get(current.photoId) : undefined; // may be a place photo
      return [...rows, ...(own && !rows.some((r) => r.id === own.id) ? [own] : [])].filter(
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

  // once on open: a later change of `current` (another tab) must not reset unsaved edits
  $effect(() =>
    untrack(() => {
      dialog.showModal();
      if (start === 'edit' && current) {
        const from = current;
        db.photos.get(from.photoId).then((p) => {
          if (isLive<Photo>(p)) edit(p, from);
          else step = 'pick';
        });
      }
    }),
  );

  function edit(p: Photo, from?: MaskPose) {
    chosen = p;
    message = '';
    pose = clampMask(shape.b, { w: p.width, h: p.height }, from ?? RESET);
    step = 'edit';
    toStage();
  }
  // the button that led here is gone: start on the stage (AC-K6)
  const toStage = () => requestAnimationFrame(() => stage?.focus());
  function back() {
    step = 'pick';
    const id = chosen?.id;
    requestAnimationFrame(() =>
      (
        dialog.querySelector<HTMLElement>(`button[data-photo="${id}"]`) ??
        dialog.querySelector<HTMLElement>('.upload input')
      )?.focus(),
    );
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
      if (uploaded && uploaded !== id) await discardRegionPhoto(uploaded);
      uploaded = id;
      const p = await db.photos.get(id);
      if (isLive<Photo>(p)) edit(p);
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
  const toTransform = (p: MaskPose) => {
    const v = zoomFromPose(p, shape.b);
    return zoomIdentity.translate(v.x, v.y).scale(v.k);
  };
  // zooming and dragging keep the rotation
  const posed = (tr: { k: number; x: number; y: number }) =>
    clampMask(shape.b, aspect, { ...poseFromZoom(tr, shape.b), rotation: pose.rotation });
  // set up once per stage: reading pose here would re-run it on every zoom event
  const zoomable = (el: SVGSVGElement) => untrack(() => setupZoom(el));
  function setupZoom(el: SVGSVGElement) {
    z = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, MAX_SCALE])
      .constrain((tr) => toTransform(posed(tr)))
      .on('zoom', (e) => (pose = posed(e.transform)));
    select(el).call(z).on('dblclick.zoom', null);
    z.transform(select(el), toTransform(pose));
    return () => {
      select(el).on('.zoom', null);
    };
  }
  const rect = $derived(chosen ? maskRect(shape.b, aspect, pose) : null);
  const rotation = $derived(pose.rotation ?? 0);
  const by = (fn: (zb: ZoomBehavior<SVGSVGElement, unknown>, s: ReturnType<typeof sel>) => void) =>
    z && stage && fn(z, sel(stage));
  const sel = (el: SVGSVGElement) => select(el);
  function nudge(dx: number, dy: number) {
    const next = clampMask(shape.b, aspect, {
      ...pose,
      offsetX: pose.offsetX + dx,
      offsetY: pose.offsetY + dy,
    });
    by((zb, s) => zb.transform(s, toTransform(next)));
  }
  const zoomBy = (f: number) => by((zb, s) => zb.scaleBy(s, f, [0, 0]));
  const zoomTo = (k: number) => by((zb, s) => zb.scaleTo(s, k, [0, 0]));
  function rotateTo(deg: number) {
    pose = clampMask(shape.b, aspect, { ...pose, rotation: deg });
    by((zb, s) => zb.transform(s, toTransform(pose)));
  }
  const rotateBy = (deg: number) => rotateTo(turn(pose.rotation, deg));
  function reset() {
    pose = { ...RESET };
    by((zb, s) => zb.transform(s, zoomIdentity));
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
    if (!chosen) return;
    // replacing a photo that belongs to no trip deletes it: ask first (AC-K8)
    if (!confirmed && current && current.photoId !== chosen.id) {
      const old = await db.photos.get(current.photoId);
      if (isLive<Photo>(old) && !old.tripId) {
        step = 'confirm';
        return;
      }
    }
    busy = true;
    try {
      const p = clampMask(shape.b, aspect, pose);
      await setMask(regionId, { photoId: chosen.id, ...p });
      ensurePersisted();
      showToast(t('mask.saved', { place }));
      close();
    } catch (err) {
      step = err instanceof PhotoGoneError ? 'pick' : 'edit';
      message = t(err instanceof PhotoGoneError ? 'mask.gone' : 'mask.failed');
    } finally {
      busy = false;
    }
  }

  const close = () => dialog.close();
  function onclosed() {
    // deleted only if no mask or trip uses it, so a saved upload stays
    if (uploaded) discardRegionPhoto(uploaded).catch(() => {});
    uploaded = null;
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
              class={{ current: p.id === current?.photoId }}
              aria-current={p.id === current?.photoId ? 'true' : undefined}
              onclick={() => edit(p, p.id === current?.photoId ? current : undefined)}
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
            {#if p.id === current?.photoId}<span class="badge">{t('picker.inUse')}</span>{/if}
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
        <clipPath id="{uid}-clip"><path d={shape.d} /></clipPath>
        {#if rect}
          {#key chosen.id}
            <image
              class="outside"
              x={rect.x}
              y={rect.y}
              width={rect.w}
              height={rect.h}
              preserveAspectRatio="none"
              transform={`rotate(${rotation} ${rect.cx} ${rect.cy})`}
              {@attach photoSrc(chosen.id, 'display')}
            />
            <g clip-path="url(#{uid}-clip)">
              <image
                x={rect.x}
                y={rect.y}
                width={rect.w}
                height={rect.h}
                preserveAspectRatio="none"
                transform={`rotate(${rotation} ${rect.cx} ${rect.cy})`}
                {@attach photoSrc(chosen.id, 'display')}
              />
            </g>
          {/key}
        {/if}
        <path class="edge" d={shape.d} />
      </g>
    </svg>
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
      <button class="btn back" onclick={back}>{t('editor.back')}</button>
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
    max-height: max(200px, min(60dvh, 100dvh - 370px));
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
    opacity: 0.3;
  }
  .edge {
    fill: none;
    stroke: var(--ink);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
    pointer-events: none;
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
      max-height: max(200px, 100dvh - 310px);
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
