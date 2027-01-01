<script lang="ts">
  import ArrowDown from '@lucide/svelte/icons/arrow-down';
  import ArrowUp from '@lucide/svelte/icons/arrow-up';
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import Star from '@lucide/svelte/icons/star';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { db, isLive, type Photo, type Trip } from '../../lib/db/schema';
  import { live } from '../../lib/db/live.svelte';
  import { deletePhoto, reorderPhotos, setCover } from '../../lib/db/services';
  import { t } from '../../lib/i18n/index.svelte';
  import { showToast } from '../components/toast.svelte';
  import CaptionInput from './CaptionInput.svelte';
  import Lightbox from './Lightbox.svelte';
  import { photoSrc } from './photoSrc';
  import { addAnyway, addFiles, remove, resume, retry, uploads } from './uploads.svelte';

  let { tripId, enabled }: { tripId: string; enabled: boolean } = $props();

  const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';
  const MANY = 10; // §2.4: more is allowed, with a hint

  const rows = live(
    () => tripId,
    () => db.photos.where('tripId').equals(tripId).sortBy('order') as Promise<Photo[]>,
  );
  const trip = live(
    () => tripId,
    () => db.trips.get(tripId),
  );
  const photos = $derived(rows.current ?? []);
  // unset cover = first photo (schema)
  // a merged backup can point the cover at a photo deleted here: fall back to the first then too
  const cover = $derived.by(() => {
    const id = isLive<Trip>(trip.current) ? trip.current.coverPhotoId : undefined;
    return photos.some((p) => p.id === id) ? id : photos[0]?.id;
  });
  const mine = $derived(uploads.items.filter((u) => u.tripId === tripId));
  const left = $derived(mine.filter((u) => u.state === 'queued' || u.state === 'working').length);
  // one line for screen readers: progress while working, then a summary (failures included)
  const status = $derived.by(() => {
    if (left) return t('photos.progress', { n: left });
    const saved = uploads.saved[tripId] ?? 0;
    const failed = mine.length;
    if (failed) return t('photos.summaryFailed', { saved, failed });
    return saved ? t('photos.summary', { saved }) : '';
  });

  let lightbox: Lightbox;
  let confirm: HTMLDialogElement;
  let toDelete = $state<string | null>(null);
  let dragging = $state<string | null>(null);
  let over = $state(false);
  let section: HTMLElement;
  // keyboard focus to restore once the list re-renders after a move or delete (the old element is gone)
  let refocus = $state<
    { id: string; act: 'earlier' | 'later'; to: number } | { deleted: string; index: number } | null
  >(null);
  $effect(() => {
    const r = refocus;
    if (!r) return;
    const q = (sel: string) => section.querySelector<HTMLElement>(sel);
    if ('act' in r) {
      const at = photos.findIndex((p) => p.id === r.id);
      if (at === -1) return void (refocus = null);
      if (at !== r.to) return; // the new order has not arrived yet
      const li = q(`li[data-photo="${r.id}"]`);
      if (!li) return;
      const btn = li.querySelector<HTMLButtonElement>(`[data-act="${r.act}"]`);
      // at either end of the list that arrow is disabled: use the other one
      (btn && !btn.disabled
        ? btn
        : li.querySelector<HTMLButtonElement>(
            `[data-act="${r.act === 'earlier' ? 'later' : 'earlier'}"]`,
          )
      )?.focus();
    } else {
      if (photos.some((p) => p.id === r.deleted)) return; // not re-rendered yet
      const next =
        section.querySelectorAll<HTMLElement>('.thumb')[Math.min(r.index, photos.length - 1)];
      (next ?? q('input[type=file]'))?.focus();
    }
    refocus = null;
  });

  function pick(list: FileList | null | undefined) {
    if (!enabled || !list?.length) return;
    addFiles(tripId, [...list]);
  }
  const fail = (p: Promise<unknown>) => p.catch(() => showToast(t('photos.saveFailed')));

  function move(id: string, to: number, act?: 'earlier' | 'later') {
    const ids = photos.map((p) => p.id).filter((x) => x !== id);
    const at = Math.max(0, Math.min(ids.length, to));
    ids.splice(at, 0, id);
    if (act) refocus = { id, act, to: at };
    reorderPhotos(tripId, ids).catch(() => {
      refocus = null;
      showToast(t('photos.saveFailed'));
    });
  }
  function askDelete(id: string) {
    toDelete = id;
    confirm.showModal();
  }
  function confirmDelete() {
    const id = toDelete;
    confirm.close();
    if (!id) return;
    refocus = { deleted: id, index: photos.findIndex((p) => p.id === id) };
    fail(deletePhoto(id));
  }

  const mb = (n = 0) => (n / 1024 / 1024).toLocaleString(undefined, { maximumFractionDigits: 0 });
</script>

<section class="photos" aria-labelledby="photos-title" bind:this={section}>
  <h2 id="photos-title">{t('photos.title', { n: photos.length })}</h2>

  {#if !enabled}
    <p class="hint">{t('trip.photosLater')}</p>
  {:else}
    <label
      class={['drop', { over }]}
      ondragover={(e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        over = true;
      }}
      ondragleave={() => (over = false)}
      ondrop={(e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        over = false;
        pick(e.dataTransfer.files);
      }}
    >
      <ImagePlus size={24} aria-hidden="true" />
      <span>{t('photos.add')}</span>
      <span class="hint">{t('photos.addHint')}</span>
      <input
        class="visually-hidden"
        type="file"
        multiple
        accept={ACCEPT}
        onchange={(e) => {
          pick(e.currentTarget.files);
          e.currentTarget.value = ''; // the same file can be picked again
        }}
      />
    </label>
    {#if photos.length > MANY}<p class="hint">{t('photos.many', { n: MANY })}</p>{/if}
  {/if}

  {#if uploads.paused && mine.length}
    <div class="quota" role="alert">
      <p>
        {t('photos.quota', { used: mb(uploads.usage?.usage), quota: mb(uploads.usage?.quota) })}
      </p>
      <button type="button" class="btn" onclick={resume}>{t('photos.resume')}</button>
    </div>
  {/if}

  <!-- always rendered: a live region added together with its text is often not announced -->
  <p class={['progress', { 'visually-hidden': !status }]} role="status">{status}</p>

  {#if mine.length}
    <ul class="uploads">
      {#each mine as u (u.key)}
        <li class={u.state}>
          <span class="name">{u.name}</span>
          <span class="state">
            {#if u.state === 'failed'}{t(`photos.err.${u.error ?? 'save-failed'}`)}
            {:else}{t(`photos.state.${u.state}`)}{/if}
          </span>
          {#if u.state === 'failed'}
            <button type="button" class="btn" onclick={() => retry(u.key)}>
              {t('common.retry')}
            </button>
            <button type="button" class="btn" onclick={() => remove(u.key)}>
              {t('photos.remove')}
            </button>
          {:else if u.state === 'duplicate'}
            <button type="button" class="btn" onclick={() => addAnyway(u.key)}>
              {t('photos.addAnyway')}
            </button>
            <button type="button" class="btn" onclick={() => remove(u.key)}>
              {t('photos.skip')}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if photos.length}
    <ol class="grid">
      {#each photos as p, i (p.id)}
        <li
          data-photo={p.id}
          class={{ dragging: dragging === p.id }}
          ondragover={(e) => dragging && e.preventDefault()}
          ondrop={(e) => {
            if (!dragging) return;
            e.preventDefault();
            move(dragging, i);
            dragging = null;
          }}
        >
          <!-- only the photo drags, so caption text can still be selected with the mouse -->
          <button
            type="button"
            class="thumb"
            draggable="true"
            aria-label={t('photos.open', { n: i + 1 })}
            onclick={() => lightbox.open(i)}
            ondragstart={(e) => {
              dragging = p.id;
              e.dataTransfer?.setData('text/plain', p.id);
            }}
            ondragend={() => (dragging = null)}
          >
            <img {@attach photoSrc(p.id, 'thumb')} alt={p.caption} draggable="false" />
          </button>
          <!-- outside the button: its visible text would have to be part of the button's name -->
          {#if p.id === cover}<span class="badge">{t('photos.isCover')}</span>{/if}
          <CaptionInput
            photoId={p.id}
            caption={p.caption}
            label={t('photos.caption', { n: i + 1 })}
          />
          <div class="tools">
            <button
              type="button"
              class="btn btn-icon"
              aria-pressed={p.id === cover}
              aria-label={t('photos.cover', { n: i + 1 })}
              title={t('photos.cover', { n: i + 1 })}
              onclick={() => fail(setCover(tripId, p.id))}
            >
              <Star size={18} aria-hidden="true" fill={p.id === cover ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              class="btn btn-icon"
              aria-label={t('photos.earlier', { n: i + 1 })}
              title={t('photos.earlier', { n: i + 1 })}
              data-act="earlier"
              disabled={i === 0}
              onclick={() => move(p.id, i - 1, 'earlier')}
            >
              <ArrowUp size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              class="btn btn-icon"
              aria-label={t('photos.later', { n: i + 1 })}
              title={t('photos.later', { n: i + 1 })}
              data-act="later"
              disabled={i === photos.length - 1}
              onclick={() => move(p.id, i + 1, 'later')}
            >
              <ArrowDown size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              class="btn btn-icon danger"
              aria-label={t('photos.delete', { n: i + 1 })}
              title={t('photos.delete', { n: i + 1 })}
              onclick={() => askDelete(p.id)}
            >
              <Trash size={18} aria-hidden="true" />
            </button>
          </div>
        </li>
      {/each}
    </ol>
  {/if}
</section>

<Lightbox
  bind:this={lightbox}
  {photos}
  thumbOf={(id) => section.querySelector<HTMLImageElement>(`li[data-photo="${id}"] .thumb img`)}
/>

<dialog bind:this={confirm} aria-labelledby="photo-delete-title" onclose={() => (toDelete = null)}>
  <h2 id="photo-delete-title">{t('photos.deleteTitle')}</h2>
  <p>{t('photos.deleteBody')}</p>
  <div class="dialog-actions">
    <!-- svelte-ignore a11y_autofocus -->
    <button type="button" class="btn" autofocus onclick={() => confirm.close()}>
      {t('common.cancel')}
    </button>
    <button type="button" class="btn btn-danger" onclick={confirmDelete}>
      {t('trip.deleteConfirm')}
    </button>
  </div>
</dialog>

<style>
  .photos {
    display: grid;
    gap: var(--space-3);
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  .hint {
    margin: 0;
    color: var(--muted);
    font-size: 14px;
  }
  .drop {
    display: grid;
    justify-items: center;
    gap: var(--space-1);
    padding: var(--space-5);
    border: 2px dashed var(--control-border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    cursor: pointer;
    text-align: center;
  }
  .drop.over,
  .drop:hover {
    border-color: var(--primary);
  }
  .drop:focus-within {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
  .progress {
    margin: 0;
  }
  .quota {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--danger);
    border-radius: var(--radius);
  }
  .quota p {
    flex: 1;
    margin: 0;
  }
  .uploads {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    gap: var(--space-1);
  }
  .uploads li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    font-size: 14px;
  }
  .uploads .name {
    flex: 1;
    min-width: 8ch;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .uploads .failed .state {
    color: var(--danger);
  }
  .grid {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: var(--space-4);
  }
  /* polaroids: white frame, a slight tilt, a strip of tape (display only) */
  .grid li {
    position: relative;
    display: grid;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-2) var(--space-1);
    background: var(--surface);
    border: 1px solid var(--line);
    box-shadow:
      0 1px 0 rgb(42 30 59 / 0.1),
      0 6px 14px rgb(42 30 59 / 0.12);
    rotate: -1.5deg;
    transition: rotate 150ms;
  }
  .grid li:nth-child(4n + 2) {
    rotate: 1.2deg;
  }
  .grid li:nth-child(4n + 3) {
    rotate: -0.6deg;
  }
  .grid li:nth-child(4n) {
    rotate: 1.8deg;
  }
  .grid li:hover,
  .grid li:focus-within {
    rotate: 0deg;
  }
  .grid li::before {
    content: '';
    position: absolute;
    z-index: 1;
    top: -8px;
    left: 50%;
    width: 52px;
    height: 16px;
    translate: -50% 0;
    rotate: -4deg;
    background: rgb(255 213 74 / 0.8);
    pointer-events: none;
  }
  .grid li:nth-child(3n + 2)::before {
    background: rgb(255 179 198 / 0.85);
  }
  .grid li:nth-child(3n)::before {
    background: rgb(196 184 255 / 0.85);
  }
  .grid li.dragging {
    opacity: 0.5;
  }
  .thumb {
    position: relative;
    padding: 0;
    border: 0;
    border-radius: 2px;
    overflow: hidden;
    aspect-ratio: 1;
    background: var(--track);
    cursor: zoom-in;
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .badge {
    position: absolute;
    top: var(--space-1);
    left: var(--space-1);
    padding: 2px var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--ink);
    color: var(--on-primary);
    font-size: 12px;
  }
  .tools {
    display: flex;
    gap: var(--space-1);
  }
  .tools .btn-icon {
    width: 36px;
    min-height: 36px;
    border-width: 1.5px;
    box-shadow: none;
  }
  .tools .danger {
    margin-left: auto;
    color: var(--danger);
  }
  dialog {
    max-width: 420px;
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-2);
  }
  .dialog-actions {
    display: flex;
    justify-content: end;
    gap: var(--space-2);
  }
</style>
