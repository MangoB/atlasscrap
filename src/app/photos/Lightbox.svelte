<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import X from '@lucide/svelte/icons/x';
  import type { Photo } from '../../lib/db/schema';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { prefs } from '../prefs.svelte';
  import { photoSrc } from './photoSrc';

  let { photos }: { photos: Photo[] } = $props();
  let dialog: HTMLDialogElement;
  let index = $state(0);
  let opened = $state(false);
  const photo = $derived(opened ? photos[Math.min(index, photos.length - 1)] : undefined);

  export function open(i: number) {
    index = i;
    opened = true;
    dialog.showModal();
  }
  const go = (d: number) => (index = (index + d + photos.length) % photos.length);

  // the photo was deleted elsewhere while open
  $effect(() => {
    if (opened && photos.length === 0) dialog.close();
  });

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
  }

  /** Camera local time, shown as written ("YYYY:MM:DD hh:mm:ss"), in the user's era. */
  function taken(p: Photo) {
    const m = p.takenAt?.match(/^(\d{4}):(\d{2}):(\d{2})/);
    if (!m) return '';
    const date = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    const locale =
      i18n.locale === 'th' ? (prefs.era === 'be' ? 'th-TH' : 'th-TH-u-ca-gregory') : 'en-GB';
    const text = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
      date,
    );
    return t('photos.taken', { date: text });
  }
</script>

<dialog
  bind:this={dialog}
  class="lightbox"
  aria-label={t('photos.viewer')}
  onclose={() => (opened = false)}
  {onkeydown}
>
  {#if photo}
    <div class="frame">
      {#key photo.id}
        <img
          {@attach photoSrc(photo.id, 'display')}
          alt={photo.caption ||
            t('photos.position', { i: photos.indexOf(photo) + 1, n: photos.length })}
          width={photo.width}
          height={photo.height}
        />
      {/key}
    </div>
    <div class="bar">
      <button class="btn btn-icon" aria-label={t('photos.prev')} onclick={() => go(-1)}>
        <ChevronLeft size={20} aria-hidden="true" />
      </button>
      <!-- a long caption scrolls in the bar: keys must reach it, and each one starts at its top -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <p
        class="meta"
        tabindex={photo.caption.length > 80 ? 0 : undefined}
        {@attach (el) => {
          void photo.id;
          el.scrollTop = 0;
        }}
      >
        <span aria-live="polite">
          {t('photos.position', { i: photos.indexOf(photo) + 1, n: photos.length })}
        </span>
        {#if photo.caption}<span class="cap">{photo.caption}</span>{/if}
        {#if photo.takenAt}<span class="date">{taken(photo)}</span>{/if}
      </p>
      <button class="btn btn-icon" aria-label={t('photos.next')} onclick={() => go(1)}>
        <ChevronRight size={20} aria-hidden="true" />
      </button>
      <button class="btn btn-icon" aria-label={t('common.close')} onclick={() => dialog.close()}>
        <X size={20} aria-hidden="true" />
      </button>
    </div>
  {/if}
</dialog>

<style>
  .lightbox {
    width: min(96vw, 1400px);
    max-width: none;
    height: min(94dvh, 1000px);
    max-height: none;
    padding: var(--space-3);
    border: 0;
    border-radius: var(--radius-lg);
    background: #111;
    color: #fff;
  }
  .lightbox[open] {
    display: grid;
    grid-template-rows: 1fr auto;
    gap: var(--space-3);
  }
  .lightbox::backdrop {
    background: rgb(0 0 0 / 0.75);
  }
  .frame {
    position: relative;
    min-height: 0;
  }
  /* absolute: max-height on a grid item in an auto row resolves to nothing and the photo overflows */
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .lightbox :focus-visible {
    outline-color: #fff; /* --primary on #111 is 2.74:1, under AC-Q2's 3:1 */
  }
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .bar .btn {
    background: #222;
    border-color: #555;
    color: #fff;
  }
  .meta {
    flex: 1;
    min-width: 0;
    max-height: 30dvh; /* a 2,000 character caption must not push the photo away */
    overflow: auto;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
    font-size: 14px;
  }
  .cap {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .date {
    color: #ccc;
  }
</style>
