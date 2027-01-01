<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import X from '@lucide/svelte/icons/x';
  import { flushSync } from 'svelte';
  import type { Photo } from '../../lib/db/schema';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { prefs } from '../prefs.svelte';
  import { photoSrc } from './photoSrc';

  let {
    photos,
    thumbOf,
  }: {
    photos: Photo[];
    /** The small picture of a photo on the page behind, if it is there: the photo flies from and to it. */
    thumbOf: (id: string) => HTMLImageElement | null | undefined;
  } = $props();
  let dialog: HTMLDialogElement;
  let index = $state(0);
  let opened = $state(false);
  let closing = $state(false);
  let img = $state<HTMLImageElement>();
  let flight: Animation | undefined;
  const photo = $derived(opened ? photos[Math.min(index, photos.length - 1)] : undefined);

  export function open(i: number) {
    flushSync(() => {
      index = i;
      opened = true;
    });
    dialog.showModal();
    const from = spot();
    if (from && !reduced()) fly([from, REST]);
  }

  // ---- the photo lifts off the page and is put back (transform and clip-path only)
  const FLIGHT = { duration: 260, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' };
  const REST = { transform: 'translate(0px, 0px) rotate(0deg) scale(1)', clipPath: 'inset(0px)' };
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function fly(frames: Parameters<Element['animate']>[0], fill: 'none' | 'forwards' = 'none') {
    flight?.cancel();
    flight = img!.animate(frames, { ...FLIGHT, fill });
    return flight;
  }

  /** The pose that puts the large photo exactly over its small picture; null when that cannot be seen. */
  function spot(): { transform: string; clipPath: string } | null {
    const thumb = photo && thumbOf(photo.id);
    if (!img || !thumb?.naturalWidth || thumb.closest('[inert]')) return null;
    const t = thumb.getBoundingClientRect();
    if (t.right <= 0 || t.bottom <= 0 || t.left >= innerWidth || t.top >= innerHeight) return null;
    const f = img.parentElement!.getBoundingClientRect(); // the frame: never transformed
    const css = getComputedStyle(thumb);
    const [w, h] = [parseFloat(css.width), parseFloat(css.height)]; // a tilted print's own size
    const { rotate } = getComputedStyle(thumb.closest('.print, li')!);
    // the photo is letterboxed in the frame, and may be cropped in its small picture
    const shown = Math.min(f.width, (f.height * photo!.width) / photo!.height);
    const scale = Math.max(w / shown, (h * photo!.width) / photo!.height / shown);
    const x = t.left + t.width / 2 - (f.left + f.width / 2);
    const y = t.top + t.height / 2 - (f.top + f.height / 2);
    return {
      transform: `translate(${x}px, ${y}px) rotate(${rotate === 'none' ? '0deg' : rotate}) scale(${scale})`,
      clipPath: `inset(${(f.height - h / scale) / 2}px ${(f.width - w / scale) / 2}px)`,
    };
  }

  function close() {
    if (closing || !img || reduced()) return dialog.close(); // a second press never waits
    closing = true;
    const now = getComputedStyle(img); // perhaps still on its way up
    const from = {
      transform: now.transform === 'none' ? REST.transform : now.transform,
      clipPath: now.clipPath === 'none' ? REST.clipPath : now.clipPath,
    };
    const to = spot();
    fly(
      to
        ? [from, to]
        : [
            { ...from, opacity: 1 },
            { ...from, opacity: 0 },
          ],
      'forwards',
    )
      .finished.then(() => dialog.close())
      .catch(() => {}); // cancelled: closed another way
  }
  function oncancel(e: Event) {
    if (!e.cancelable || closing) return; // Esc again: the browser closes it at once
    e.preventDefault();
    close();
  }
  function onclose() {
    flight?.cancel();
    flight = undefined;
    opened = closing = false;
  }
  const go = (d: number) => {
    if (!closing) index = (index + d + photos.length) % photos.length;
  };

  // the photo was deleted elsewhere while open
  $effect(() => {
    if (opened && photos.length === 0) dialog.close();
  });

  function onkeydown(e: KeyboardEvent) {
    // on its way down already: the key is for the page behind, which gets its focus back first
    if (closing) return void (/^(Arrow(Left|Right)|Home|End)$/.test(e.key) && dialog.close());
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
  class={['lightbox', { closing }]}
  aria-label={t('photos.viewer')}
  {onclose}
  {oncancel}
  {onkeydown}
>
  {#if photo}
    <div class="frame">
      {#key photo.id}
        <!-- starts as the small picture, already decoded; photoSrc puts the large one in its place -->
        <img
          bind:this={img}
          {@attach (el) => {
            const small = thumbOf(photo.id)?.currentSrc;
            if (small && !el.src) el.src = small;
          }}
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
      <button class="btn btn-icon" aria-label={t('common.close')} onclick={close}>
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
    overflow: visible; /* a photo on its way from the page's edge is not cut off */
    animation: dim 260ms;
    display: grid;
    grid-template-rows: 1fr auto;
    gap: var(--space-3);
  }
  .lightbox::backdrop {
    background: rgb(0 0 0 / 0.75);
    animation: appear 260ms;
  }
  .lightbox[open] .bar {
    animation: appear 260ms;
  }
  .lightbox.closing {
    animation: undim 260ms forwards;
  }
  .lightbox.closing::backdrop,
  .lightbox.closing .bar {
    animation: vanish 260ms forwards;
  }
  @keyframes dim {
    from {
      background-color: transparent;
    }
  }
  @keyframes appear {
    from {
      opacity: 0;
    }
  }
  /* names of their own: the same animation played backwards would not start again */
  @keyframes undim {
    to {
      background-color: transparent;
    }
  }
  @keyframes vanish {
    to {
      opacity: 0;
    }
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
