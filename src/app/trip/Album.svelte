<script lang="ts">
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import ImagePlus from '@lucide/svelte/icons/image-plus';
  import Pencil from '@lucide/svelte/icons/pencil';
  import { tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { makeLeaf, type Leaf } from '../../lib/album/leaf';
  import { albumPages, spreads, type Page } from '../../lib/album/pages';
  import { displayYear } from '../../lib/dates';
  import { live } from '../../lib/db/live.svelte';
  import { db, isLive, type Photo, type Trip } from '../../lib/db/schema';
  import { i18n, placeName, t } from '../../lib/i18n/index.svelte';
  import { defaultTitle } from '../../lib/trips';
  import Avatar from '../companions/Avatar.svelte';
  import Mascot from '../components/Mascot.svelte';
  import TopBar from '../components/TopBar.svelte';
  import { loadPlaces, type Place } from '../map/search-index';
  import Lightbox from '../photos/Lightbox.svelte';
  import { photoSrc } from '../photos/photoSrc';
  import { prefs } from '../prefs.svelte';
  import { mapHash } from '../router.svelte';
  import { tripDates } from './dates';
  import PlaceShape from './PlaceShape.svelte';

  /** A trip as a scrapbook to look through; changes are made on the trip's own page. */
  let { id }: { id: string } = $props();

  const MAX_NAMES = 4; // places and companions on the cover
  const MAX_SHAPES = 12;
  const MAX_SHARP = 2; // full-size photos in memory at once
  const SHARP_PX = 512 * 1.5; // the thumb is 512px: enough until shown this large

  // live: the trip page saves while it closes, so its last edit can arrive after this page opens
  const row = live(
    () => id,
    async () => (await db.trips.get(id)) ?? null,
  );
  const rows = live(
    () => id,
    () => db.photos.where('tripId').equals(id).sortBy('order') as Promise<Photo[]>,
  );
  const trip = $derived(isLive<Trip>(row.current ?? undefined) ? (row.current as Trip) : null);
  const photos = $derived(rows.current ?? []);
  const cover = $derived(photos.find((p) => p.id === trip?.coverPhotoId) ?? photos[0]);
  const ready = $derived(row.current !== undefined && rows.current !== undefined);

  let places = $state.raw<Map<string, Place>>(new Map());
  loadPlaces().then(
    (list) => (places = new Map(list.map((p) => [p.id, p]))),
    () => {}, // names fall back to ids
  );
  const nameOf = (rid: string) => {
    const p = places.get(rid);
    return p ? placeName(p) : rid;
  };
  const title = $derived(
    trip &&
      (trip.title ||
        defaultTitle(trip.regionIds.map(nameOf), displayYear(trip.year, i18n.locale, prefs.era))),
  );

  // ---- pages ----
  let width = $state(0);
  let height = $state(0);
  const perView = $derived(width >= 860 && width > height * 1.2 ? 2 : 1);
  const pages = $derived(trip ? albumPages(photos, !!trip.note.trim()) : []);
  const book = $derived(pages.length ? spreads(pages, perView) : []);
  let at = $state(0); // first page in view: stays when the window changes between one and two pages
  const open = $derived(Math.min(Math.floor(at / perView), Math.max(0, book.length - 1)));
  const position = $derived.by(() => {
    const a = open * perView + 1;
    const b = Math.min(a + perView - 1, pages.length);
    return a === b
      ? t('album.page', { n: a, total: pages.length })
      : t('album.pages', { a, b, total: pages.length });
  });

  let bookEl = $state<HTMLElement>();
  async function show(i: number, dragged = false) {
    const to = Math.max(0, Math.min(book.length - 1, i));
    if (to === open) return;
    if (!dragged) {
      held = null;
      settle(); // a turn still running is finished at once
    }
    const had = document.activeElement;
    const from = open;
    if (!leaf) lift(from, to);
    at = to * perView;
    if (leaf) run(to > from ? 1 : 0); // the page is already changed: the sheet only catches up
    await tick();
    // focus never stays on a page put away, nor on a button that just became unavailable
    if (!had?.isConnected || had.closest('[inert]') || had.matches(':disabled'))
      bookEl?.querySelector<HTMLElement>('.spread:not([inert])')?.focus({ preventScroll: true });
  }
  // ---- the turning sheet ----
  let hostEl = $state<HTMLElement>();
  let mainEl: HTMLElement;
  let low = $state(false); // the page scrolls: its scrollbar must stay, or the book changes size in mid-turn
  let turning = $state<number | null>(null); // the sheet lies between this spread and the next
  let leaf: Leaf | undefined;
  let p = 0; // 0 = before the turn, 1 = after it
  let raf = 0;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Takes the sheet between two neighbouring spreads off the book. */
  function lift(from: number, to: number) {
    if (Math.abs(to - from) !== 1 || reduced() || !hostEl) return;
    const a = Math.min(from, to);
    const paper = (i: number, n: number) =>
      bookEl!.querySelector(`.spread[data-i="${i}"] > .page:nth-child(${n})`);
    low = mainEl.scrollHeight > mainEl.clientHeight;
    // one page at a time: the back of the sheet is blank
    leaf = makeLeaf(hostEl, paper(a, perView), perView === 2 ? paper(a + 1, 1) : null);
    turning = a;
    p = to > from ? 0 : 1;
    leaf.turn(p);
  }
  function settle() {
    cancelAnimationFrame(raf);
    leaf?.remove();
    leaf = undefined;
    turning = null;
  }
  function run(end: 0 | 1) {
    const start = p;
    const ms = 120 + 480 * Math.abs(end - start);
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - t0) / ms));
      const eased = start === 1 - end ? t * t * (3 - 2 * t) : 1 - (1 - t) ** 2; // let go: no new start
      leaf?.turn((p = start + (end - start) * eased));
      if (t < 1) raf = requestAnimationFrame(step);
      else settle();
    };
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(step);
  }
  // a new window size or changed photos: the sheet no longer matches the book
  $effect(() => {
    void [width, height, book];
    untrack(() => {
      held = null;
      settle();
    });
  });
  $effect(() => settle);

  // ---- dragging a page ----
  const TAP = 8; // px: less is a press on a photo
  const EDGE = 24; // px at the sides of the screen belong to the phone's own back gesture
  let held: { id: number; x: number; y: number; to: number | null; vx: number; t: number } | null =
    null;
  let swallow = false; // the click that ends a drag opens nothing

  function onpointerdown(e: PointerEvent) {
    swallow = false;
    if (!e.isPrimary || e.button !== 0) return;
    if (e.pointerType === 'touch' && (e.clientX < EDGE || e.clientX > innerWidth - EDGE)) return;
    held = { id: e.pointerId, x: e.clientX, y: e.clientY, to: null, vx: 0, t: e.timeStamp };
  }
  let lastX = 0;
  function onpointermove(e: PointerEvent) {
    if (!held || e.pointerId !== held.id) return;
    const dx = e.clientX - held.x;
    if (held.to === null) {
      if (!(e.buttons & 1)) return void (held = null); // let go outside the book
      const dy = e.clientY - held.y;
      if (Math.hypot(dx, dy) < TAP) return;
      swallow = true;
      const to = open + (dx < 0 ? 1 : -1);
      if (Math.abs(dy) > Math.abs(dx) || !book[to]) return void (held = null);
      settle();
      held.to = to;
      bookEl!.setPointerCapture(e.pointerId);
      lastX = held.x;
      lift(open, to);
    }
    const ms = e.timeStamp - held.t;
    if (ms > 0) held.vx = 0.6 * held.vx + (0.4 * (e.clientX - lastX)) / ms; // px/ms, smoothed
    lastX = e.clientX;
    held.t = e.timeStamp;
    const forward = held.to > open;
    const share = Math.min(1, Math.max(0, (forward ? -dx : dx) / reach()));
    p = forward ? share : 1 - share;
    leaf?.turn(p);
  }
  const reach = () => (hostEl?.offsetWidth ?? 1) * (perView === 2 ? 2 : 1.1);
  function onpointerup(e: PointerEvent) {
    setTimeout(() => (swallow = false)); // that click comes at once, or (fingers) never
    if (!held || e.pointerId !== held.id) return;
    const { to, x, t, vx } = held;
    if (to === null) return void (held = null);
    const way = to > open ? -1 : 1;
    const share = ((e.clientX - x) * way) / reach();
    const flick = e.timeStamp - t < 100 && vx * way > 0.4 && share > 0;
    const go = e.type === 'pointerup' && (flick || share > (leaf ? 0.5 : 0.15));
    if (go) show(to, true);
    else if (leaf) run(to > open ? 0 : 1); // back to where it was
    held = null;
  }
  function onclickcapture(e: MouseEvent) {
    if (!swallow || e.detail === 0) return; // 0: a key or a screen reader
    swallow = false;
    e.preventDefault();
    e.stopPropagation();
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (document.querySelector('dialog[open]')) return; // the viewer has its own arrow keys
    if ((e.target as Element).closest?.('input, textarea, select')) return;
    const to = { ArrowLeft: open - 1, ArrowRight: open + 1, Home: 0, End: book.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    show(to);
  }

  // ---- full-size files only for the largest photos in view
  const sharp = new SvelteSet<string>();
  $effect(() => {
    void [width, height, photos, open, book];
    if (turning !== null) return; // not while a page moves
    const shown = [
      ...(bookEl?.querySelectorAll<HTMLElement>('.spread:not([inert]) [data-photo]') ?? []),
    ]
      .map((el) => ({
        id: el.dataset.photo!,
        px: Math.max(el.clientWidth, el.clientHeight) * (devicePixelRatio || 1),
      }))
      .filter((x) => x.px > SHARP_PX)
      .toSorted((a, b) => b.px - a.px);

    const want = new Set(shown.map((x) => x.id).slice(0, MAX_SHARP));
    for (const x of sharp) if (!want.has(x)) sharp.delete(x);
    for (const x of want) sharp.add(x);
  });

  // ---- a note longer than its page is cut at a whole line; the rest opens in a dialog
  let cut = $state(false);
  let noteDialog = $state<HTMLDialogElement>();
  function fitNote(p: HTMLElement) {
    void trip?.note; // runs again for each text: a longer one can fill the same box
    const box = p.parentElement!;
    const seen = new ResizeObserver(() => {
      const line = parseFloat(getComputedStyle(p).lineHeight);
      p.style.setProperty(
        '-webkit-line-clamp',
        String(Math.max(1, Math.floor(box.clientHeight / line))),
      );
      cut = p.scrollHeight > p.clientHeight + 1;
    });
    seen.observe(box);
    seen.observe(p); // fonts arriving and edits change the text's height
    return () => seen.disconnect();
  }

  let lightbox = $state<Lightbox>();
</script>

<svelte:window {onkeydown} />

<TopBar>
  {#snippet breadcrumb()}
    <a class="back" href={mapHash(null)}>
      <ArrowLeft size={18} aria-hidden="true" />{t('trip.back')}
    </a>
  {/snippet}
  {#snippet search()}
    {#if trip}
      <a class="btn edit" href="#/trip/{id}">
        <Pencil size={18} aria-hidden="true" /><span>{t('trip.edit')}</span>
      </a>
    {/if}
  {/snippet}
</TopBar>

<main class={['album', { turning: turning !== null && !low }]} bind:this={mainEl}>
  <h1 class="visually-hidden">{title || t('album.label')}</h1>
  {#if row.error || rows.error}
    <p class="state" role="alert">{t('album.loadFailed')}</p>
  {:else if ready && !trip}
    <p class="state">{t('trip.notFound')}</p>
  {:else}
    <div class="stage" bind:clientWidth={width} bind:clientHeight={height}>
      <section
        class={['book', { two: perView === 2 }]}
        aria-label={t('album.label')}
        bind:this={bookEl}
        {onpointerdown}
        {onpointermove}
        {onpointerup}
        onpointercancel={onpointerup}
        {onclickcapture}
      >
        {#if !ready}
          <div class="spread">
            <div class="page middle" role="status">
              <Mascot size={72} />
              <p>{t('trip.loading')}</p>
            </div>
          </div>
        {:else}
          <!-- only the pages in view and their neighbours exist -->
          {#each book as spread, i (`${perView}/${i}`)}
            {#if Math.abs(i - open) <= 1}
              <div
                class={[
                  'spread',
                  { seen: i === open || i === turning || i - 1 === turning, rest: i === turning },
                ]}
                data-i={i}
                inert={i !== open}
                tabindex="-1"
                role="group"
                aria-label={i === open ? position : undefined}
              >
                {#each spread as page, n (n)}
                  {@render paper(page)}
                {/each}
              </div>
            {/if}
          {/each}
        {/if}
        <div class="host" bind:this={hostEl} aria-hidden="true" inert></div>
      </section>
    </div>
    <nav class="turn" aria-label={t('album.label')}>
      <button
        class="btn btn-icon"
        aria-label={t('album.prev')}
        disabled={open === 0}
        onclick={() => show(open - 1)}
      >
        <ChevronLeft size={22} aria-hidden="true" />
      </button>
      <p aria-live="polite">{ready ? position : ''}</p>
      <button
        class="btn btn-icon"
        aria-label={t('album.next')}
        disabled={open >= book.length - 1}
        onclick={() => show(open + 1)}
      >
        <ChevronRight size={22} aria-hidden="true" />
      </button>
    </nav>
  {/if}
</main>

{#snippet print(p: Photo)}
  <!-- as large as the .slot around it allows, always the whole photo -->
  <span class="print" data-photo={p.id} style:--ratio={p.width / p.height}>
    <img {@attach photoSrc(p.id, sharp.has(p.id) ? 'display' : 'thumb')} alt="" draggable="false" />
  </span>
{/snippet}

{#snippet paper(page: Page<Photo>)}
  {#if page.kind === 'cover' && trip}
    <div class="page cover">
      <p class="title">{title}</p>
      <p class="when">{tripDates(trip)}</p>
      {#if cover}
        <div class="slot">{@render print(cover)}</div>
      {:else}
        <div class="middle"><Mascot variant="wave" size={120} /></div>
      {/if}
      <ul class="names">
        {#each trip.regionIds.slice(0, MAX_NAMES) as rid (rid)}
          <li class="chip"><span>{nameOf(rid)}</span></li>
        {/each}
        {#if trip.regionIds.length > MAX_NAMES}
          <li class="chip more">+{trip.regionIds.length - MAX_NAMES}</li>
        {/if}
      </ul>
      {#if trip.companions.length}
        <ul class="names" aria-label={t('trip.companions')}>
          {#each trip.companions.slice(0, MAX_NAMES) as name (name)}
            <li class="who"><Avatar {name} size={28} /><span>{name}</span></li>
          {/each}
          {#if trip.companions.length > MAX_NAMES}
            <li class="chip more">+{trip.companions.length - MAX_NAMES}</li>
          {/if}
        </ul>
      {/if}
    </div>
  {:else if page.kind === 'note' && trip}
    <div class="page">
      <h2>{t('trip.note')}</h2>
      <div class="note"><p {@attach fitNote}>{trip.note.trim()}</p></div>
      <!-- keeps its room while hidden, or showing it could push the note in and out of "too long" -->
      <button class={['btn', 'all', { idle: !cut }]} onclick={() => noteDialog?.showModal()}>
        {t('album.readAll')}
      </button>
    </div>
  {:else if page.kind === 'photos'}
    <ul class="page photos {page.layout}">
      {#each page.photos as p (p.id)}
        {const i = $derived(photos.indexOf(p))}
        <li class={['slot', { captioned: p.caption }]}>
          <button
            class="photo"
            aria-label={t('photos.open', { n: i + 1 })}
            onclick={() => lightbox?.open(i)}
          >
            {@render print(p)}
          </button>
          {#if p.caption}<p class="caption">{p.caption}</p>{/if}
        </li>
      {/each}
    </ul>
  {:else if page.kind === 'empty'}
    <div class="page middle">
      <Mascot variant="sleepy" size={96} />
      <p>{t('album.empty')}</p>
      <a class="btn btn-primary" href="#/trip/{id}">
        <ImagePlus size={18} aria-hidden="true" />{t('album.addPhotos')}
      </a>
    </div>
  {:else if page.kind === 'places' && trip}
    {const shown = $derived(trip.regionIds.slice(0, MAX_SHAPES))}
    <div class="page">
      <h2>{t('album.places')}</h2>
      <ul class="shapes" style:--cols={Math.ceil(Math.sqrt(shown.length))}>
        {#each shown as rid (rid)}
          <li><PlaceShape id={rid} /><span>{nameOf(rid)}</span></li>
        {/each}
      </ul>
      {#if trip.regionIds.length > MAX_SHAPES}
        <p class="rest">{t('album.morePlaces', { n: trip.regionIds.length - MAX_SHAPES })}</p>
      {/if}
    </div>
  {:else}
    <div class="page"></div>
  {/if}
{/snippet}

<Lightbox
  bind:this={lightbox}
  {photos}
  thumbOf={(pid) =>
    bookEl?.querySelector<HTMLImageElement>(
      `.spread:not([inert]) .photos [data-photo="${pid}"] img`,
    )}
/>

{#if trip}
  <dialog class="whole" bind:this={noteDialog} aria-labelledby="whole-title">
    <h2 id="whole-title">{t('trip.note')}</h2>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="text" tabindex="0" role="region" aria-labelledby="whole-title">{trip.note}</div>
    <button class="btn" onclick={() => noteDialog?.close()}>{t('common.close')}</button>
  </dialog>
{/if}

<style>
  .album {
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: var(--space-3);
    min-height: 0;
    padding: var(--space-4) var(--space-4) var(--space-3);
    overflow: hidden auto;
  }
  .back {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--primary);
  }
  .state {
    margin: 0;
    padding: var(--space-4);
  }
  /* the book fills the window; a very low window (a phone on its side) scrolls instead */
  .stage {
    display: grid;
    place-items: center;
    flex: 1;
    min-height: 440px;
    container-type: size;
  }
  .book {
    --w: min(100cqw, 110cqh);
    position: relative;
    width: var(--w);
    height: 100cqh;
    touch-action: pan-y pinch-zoom;
    user-select: none; /* dragging turns the page; the note is selectable in its dialog */
    -webkit-user-select: none;
  }
  .book.two {
    --w: min(100cqw, 240cqh);
  }
  /* a page width that divides into the 6 strips of a turning sheet, plus the shadow. Not as a second
     `width` above: with a var() in it, a browser without round() would drop both */
  @supports (width: round(down, 10px, 6px)) {
    .book {
      width: calc(round(down, var(--w) - 6px, 12px) + 6px);
    }
  }
  .book.two::after {
    content: '';
    position: absolute;
    z-index: 1; /* under a turning sheet */
    inset: 2px auto 8px calc((100% - 6px) / 2);
    border-left: 2px dashed var(--map-border);
    pointer-events: none;
  }
  .spread {
    position: absolute;
    inset: 0 6px 6px 0; /* room for the hard shadow */
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    background: #fffdf6;
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-2);
  }
  .spread:not(.seen) {
    visibility: hidden;
  }
  /* while a sheet turns: what it has left stays on the left, the next pages wait under it */
  .spread.rest {
    z-index: 1;
    opacity: 0; /* not visibility: the page being opened must be able to take focus */
  }
  .two .spread.rest {
    opacity: 1;
    clip-path: inset(0 50% 0 0);
  }
  /* a sheet near the eye is larger than the book: cut off at the window, never scrolled to */
  .turning {
    overflow: hidden;
  }

  /* ---- the turning sheet (built in lib/album/leaf.ts) */
  .host {
    position: absolute;
    z-index: 2;
    inset: 0 6px 6px 0;
    pointer-events: none;
  }
  .two .host {
    left: calc((100% - 6px) / 2);
  }
  .host :global(.leaf) {
    position: absolute;
    inset: 0;
    perspective: 1400px;
    perspective-origin: 50% 50%;
  }
  .two .host :global(.leaf) {
    perspective: 2600px;
    perspective-origin: 0 50%;
  }
  .host :global(.face) {
    position: absolute;
    inset: 0 auto 0 0;
    overflow: hidden;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    transform-origin: 0 50%;
  }
  .host :global(.sheet) {
    position: absolute;
    inset: 0 auto 0 0;
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    overflow: hidden;
    background: #fffdf6;
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-lg);
  }
  .two .host :global(.front .sheet) {
    border-left: 0;
    border-radius: 0 var(--radius-lg) var(--radius-lg) 0;
  }
  .two .host :global(.back .sheet) {
    border-right: 0;
    border-radius: var(--radius-lg) 0 0 var(--radius-lg);
  }
  .host :global(:is(.sheet > .shade, .cast)) {
    position: absolute;
    inset: 0;
    background: linear-gradient(90deg, transparent 5%, var(--ink));
    opacity: 0;
  }
  .host :global(.cast) {
    background: linear-gradient(90deg, var(--ink), transparent 60%);
    border-radius: var(--radius-lg);
  }
  .two .host :global(.cast) {
    border-radius: 0;
  }
  .page {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
    min-height: 0;
    margin: 0;
    padding: var(--space-5);
    list-style: none;
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  .middle {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    min-height: 0;
    text-align: center;
  }
  .page p,
  h2 {
    margin: 0;
  }

  /* ---- a print hugs its photo; a caption keeps close to it, whatever the shape of the slot */
  .slot {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-width: 0;
    min-height: 0;
    container-type: size;
  }
  .print {
    display: block;
    width: min(96cqw, (96cqh - var(--caption, 0px)) * var(--ratio));
    aspect-ratio: var(--ratio);
    background: var(--track);
    border: 6px solid var(--surface);
    outline: 1.5px solid var(--ink);
    border-radius: 4px;
    box-shadow: 4px 4px 0 var(--ink);
    overflow: hidden;
    rotate: -0.8deg;
  }
  li:nth-child(even) .print {
    rotate: 0.8deg;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  /* ---- cover */
  .cover {
    text-align: center;
  }
  .title {
    display: -webkit-box;
    flex: none;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
    font-family: var(--font-head);
    font-weight: 700;
    font-size: clamp(22px, 2.4vw, 40px);
    line-height: 1.35;
  }
  .when {
    color: var(--muted);
  }
  .names {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-1) var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 14px;
  }
  .names li {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    max-width: 100%;
  }
  .names span:last-child {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chip {
    padding: 0 var(--space-2);
    background: var(--chip-visited);
    border: 1px solid var(--ink);
    border-radius: var(--radius-pill);
  }
  .chip.more {
    background: var(--surface);
  }

  /* ---- note */
  .note {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .note p {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    overflow: hidden;
    line-height: 30px;
    white-space: pre-wrap;
  }
  .all {
    align-self: center;
    flex: none;
  }
  .idle {
    visibility: hidden;
  }
  .whole {
    width: min(92vw, 720px);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-2);
  }
  .text {
    max-height: 60dvh;
    margin: var(--space-3) 0;
    overflow: auto;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }

  /* ---- photos */
  .photos {
    display: grid;
    grid-auto-rows: minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
  }
  .photos.cols,
  .photos.grid,
  .photos.big-top,
  .photos.big-left {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .big-top li:first-child,
  .book:not(.two) .big-left li:first-child {
    grid-area: 1 / 1 / 2 / -1;
  }
  .big-top,
  .book:not(.two) .big-left {
    grid-template-rows: minmax(0, 3fr) minmax(0, 2fr);
  }
  .two .big-left li:first-child {
    grid-row: 1 / 3;
  }
  .captioned {
    --caption: 60px; /* two lines and the gap */
  }
  .photo {
    flex: none;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    cursor: zoom-in;
  }
  .photo:focus-visible {
    outline-offset: 1px; /* the page clips further out */
  }
  .caption {
    display: -webkit-box;
    flex: none;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    font-size: 15px;
    text-align: center;
  }

  /* ---- places */
  .shapes {
    display: grid;
    flex: 1;
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
    grid-auto-rows: minmax(0, 1fr);
    gap: var(--space-3);
    min-height: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .shapes li {
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    min-height: 0;
    text-align: center;
    font-size: 14px;
  }
  .shapes span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rest {
    color: var(--muted);
    text-align: center;
  }

  .turn {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: var(--space-4);
  }
  .turn p {
    min-width: 9em;
    margin: 0;
    text-align: center;
  }
  @media (max-width: 700px) {
    .album {
      padding: var(--space-3) var(--space-3) var(--space-2);
    }
    .page {
      padding: var(--space-4);
    }
    .back {
      font-size: 15px; /* whole beside the pencil at 360px */
    }
    /* phones: the pencil alone, the words stay for screen readers */
    .edit {
      flex: none;
      width: 44px;
      padding: 0;
    }
    .edit span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }
</style>
