<script lang="ts">
  // A companion's colour and small photo. Nothing is written until Save.
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Upload from '@lucide/svelte/icons/upload';
  import { onDestroy, onMount, tick } from 'svelte';
  import { COLOR_NAMES, COMPANION_COLORS, initialOf } from '../../lib/companions';
  import { setCompanion } from '../../lib/db/services';
  import { t } from '../../lib/i18n/index.svelte';
  import { clampMask, maskRect, RESET, type Bounds, type MaskPose } from '../../lib/mask/math';
  import { makeAvatar } from '../../lib/photos/avatar';
  import { createPhotoQueue } from '../../lib/photos/queue';
  import { showToast } from '../components/toast.svelte';
  import { ensurePersisted } from '../storage';
  import { lookOf } from './companions.svelte';

  let { name, onclose }: { name: string; onclose: () => void } = $props();

  const uid = $props.id();
  const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';
  const FRAME: Bounds = [
    [0, 0],
    [1, 1],
  ];
  const MAX_ZOOM = 5;

  let dialog: HTMLDialogElement;
  let upload: HTMLInputElement;
  let stage: HTMLElement | undefined = $state();
  // svelte-ignore state_referenced_locally (as it was on open: another tab must not reset edits)
  const saved = lookOf(name);
  let color = $state(saved.color);
  let kept = $state(!!saved.avatar); // the stored photo stays
  let fresh = $state.raw<{ blob: Blob; url: string; w: number; h: number } | null>(null);
  let pose = $state.raw<MaskPose>(RESET);
  const rect = $derived(fresh && maskRect(FRAME, fresh, pose));
  let busy = $state(false);
  let progress = $state('');
  let message = $state('');

  const queue = createPhotoQueue();
  onMount(() => dialog.showModal());
  onDestroy(() => {
    queue.dispose();
    drop();
  });

  function drop() {
    if (fresh) URL.revokeObjectURL(fresh.url);
    fresh = null;
  }
  const move = (p: Partial<MaskPose>) =>
    fresh && (pose = clampMask(FRAME, fresh, { ...pose, ...p }, MAX_ZOOM));
  const shift = (dx: number, dy: number) =>
    move({ offsetX: pose.offsetX + dx, offsetY: pose.offsetY + dy });

  async function onfile() {
    const file = upload.files?.[0];
    upload.value = '';
    if (!file) return;
    busy = true;
    message = '';
    progress = t('picker.processing');
    const r = await queue.process(file); // the same pipeline as trip photos: HEIC, size limits, no EXIF
    busy = false;
    progress = '';
    if (!r.ok) {
      if (r.code === 'cancelled') return; // closed meanwhile
      message = t(`photos.err.${r.code}`);
      await tick();
      upload.focus(); // it was disabled meanwhile
      return;
    }
    drop();
    const { display: blob, width: w, height: h } = r.photo;
    fresh = { blob, url: URL.createObjectURL(blob), w, h };
    pose = RESET;
    await tick();
    stage?.focus();
  }
  function removePhoto() {
    drop();
    kept = false;
    upload.focus(); // this button is gone
  }

  let from: [number, number] | null = null; // the last point of a drag
  function onpointerdown(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (!e.isPrimary || e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    from = [e.clientX, e.clientY];
  }
  function onpointermove(e: PointerEvent & { currentTarget: HTMLElement }) {
    if (!from || !e.isPrimary) return;
    const { clientWidth: width, clientHeight: height } = e.currentTarget; // without the ring
    shift((e.clientX - from[0]) / width, (e.clientY - from[1]) / height);
    from = [e.clientX, e.clientY];
  }
  function onkeydown(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft') shift(-step, 0);
    else if (e.key === 'ArrowRight') shift(step, 0);
    else if (e.key === 'ArrowUp') shift(0, -step);
    else if (e.key === 'ArrowDown') shift(0, step);
    else return;
    e.preventDefault();
  }

  async function save() {
    busy = true;
    message = '';
    try {
      const avatar = fresh ? await makeAvatar(fresh.blob, pose) : kept ? saved.avatar : undefined;
      await setCompanion(name, { color, avatar });
      ensurePersisted();
      showToast(t('companion.saved', { name }), undefined, 5000, 'companion');
      dialog.close();
    } catch {
      message = t('companion.failed');
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="{uid}-title"
  {onclose}
  onkeydown={(e) => e.stopPropagation()}
>
  <h2 id="{uid}-title">{t('companion.title', { name })}</h2>

  <div class="look">
    {#if fresh && rect}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (keys move the photo) -->
      <div
        bind:this={stage}
        class="face movable"
        style:border-color={COMPANION_COLORS[color]}
        role="application"
        aria-label={t('editor.stage')}
        aria-describedby="{uid}-hint"
        tabindex="0"
        {onpointerdown}
        {onpointermove}
        onlostpointercapture={() => (from = null)}
        {onkeydown}
      >
        <img
          src={fresh.url}
          alt=""
          draggable="false"
          style:left="{rect.x * 100}%"
          style:top="{rect.y * 100}%"
          style:width="{rect.w * 100}%"
          style:height="{rect.h * 100}%"
        />
      </div>
    {:else}
      <div
        class="face"
        aria-hidden="true"
        style:background={COMPANION_COLORS[color]}
        style:border-color={COMPANION_COLORS[color]}
      >
        {#if kept && saved.url}
          <img class="whole" src={saved.url} alt="" />
        {:else}
          {initialOf(name)}
        {/if}
      </div>
    {/if}

    <div class="photo">
      <label class="btn">
        <input
          bind:this={upload}
          class="visually-hidden"
          type="file"
          accept={ACCEPT}
          onchange={onfile}
          disabled={busy}
        />
        <Upload size={18} aria-hidden="true" />
        {t(fresh || kept ? 'companion.changePhoto' : 'companion.addPhoto')}
      </label>
      {#if fresh || kept}
        <button type="button" class="btn" onclick={removePhoto} disabled={busy}>
          <Trash2 size={18} aria-hidden="true" />{t('companion.removePhoto')}
        </button>
      {/if}
    </div>
  </div>

  {#if fresh}
    <label class="zoom">
      {t('editor.zoom')}
      <input
        type="range"
        min="1"
        max={MAX_ZOOM}
        step="0.05"
        bind:value={() => pose.scale, (scale) => move({ scale })}
      />
    </label>
    <p class="hint" id="{uid}-hint">{t('companion.moveHint')}</p>
  {/if}

  <fieldset>
    <legend>{t('companion.color')}</legend>
    {#each COLOR_NAMES as c (c)}
      <label class="swatch" title={t(`companion.color.${c}`)}>
        <input type="radio" name="{uid}-color" value={c} bind:group={color} />
        <span style:background={COMPANION_COLORS[c]}></span>
        <span class="visually-hidden">{t(`companion.color.${c}`)}</span>
      </label>
    {/each}
  </fieldset>

  <p class="hint">{t('companion.where')}</p>
  <p class="hint" role="status">{progress}</p>
  <p class="msg" role="alert">{message}</p>
  <div class="actions">
    <button type="button" class="btn" onclick={() => dialog.close()}>{t('common.cancel')}</button>
    <button type="button" class="btn btn-primary" onclick={save} disabled={busy}>
      {t('common.save')}
    </button>
  </div>
</dialog>

<style>
  dialog {
    width: min(440px, 100vw - 32px);
    max-height: calc(100dvh - 32px);
    padding: var(--space-4);
    scroll-padding-bottom: 80px; /* what gets focus is not under the buttons */
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-2);
  }
  h2 {
    margin: 0 0 var(--space-4);
    font-size: 20px;
    overflow-wrap: anywhere;
  }
  .look {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
  }
  .face {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    width: 160px;
    height: 160px;
    overflow: hidden;
    border: 6px solid;
    border-radius: 50%;
    outline: var(--border-w) solid var(--ink);
    font-family: var(--font-head);
    font-size: 72px;
    font-weight: 700;
    line-height: 1;
  }
  @media (max-width: 380px) {
    .face {
      width: 104px;
      height: 104px;
      font-size: 48px;
    }
    .look {
      gap: var(--space-2);
    }
  }
  .face img {
    position: absolute;
    max-width: none;
    user-select: none;
  }
  .face .whole {
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .movable {
    cursor: grab;
    touch-action: none;
  }
  .movable:active {
    cursor: grabbing;
  }
  .movable:focus-visible {
    outline: 4px solid var(--primary);
  }
  .photo {
    display: grid;
    gap: var(--space-3);
  }
  .photo label:focus-within {
    outline: 3px solid var(--primary);
    outline-offset: 3px;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    margin-top: var(--space-3);
  }
  .zoom input {
    flex: 1;
    min-width: 0;
    height: 32px;
  }
  .hint {
    margin: var(--space-2) 0 0;
    font-size: 14px;
    color: var(--muted);
  }
  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin: var(--space-4) 0 0;
    padding: 0;
    border: 0;
  }
  legend {
    margin-bottom: var(--space-1);
    padding: 0;
    font-weight: 600;
  }
  .swatch {
    position: relative;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    cursor: pointer;
  }
  .swatch input {
    position: absolute;
    inset: 0;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .swatch span:first-of-type {
    width: 32px;
    height: 32px;
    border: var(--border-w) solid var(--ink);
    border-radius: 50%;
  }
  .swatch input:checked + span {
    box-shadow:
      0 0 0 3px var(--surface),
      0 0 0 6px var(--ink);
  }
  .swatch input:focus-visible + span {
    outline: 3px solid var(--primary);
    outline-offset: 7px;
  }
  .msg {
    margin: var(--space-2) 0;
    color: var(--danger);
  }
  .actions {
    position: sticky; /* in view on small screens */
    bottom: calc(-1 * var(--space-4));
    margin-bottom: calc(-1 * var(--space-4));
    padding: var(--space-2) 0 var(--space-4);
    background: var(--surface);
    display: flex;
    justify-content: end;
    gap: var(--space-2);
  }
</style>
