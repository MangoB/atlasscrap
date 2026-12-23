<script lang="ts">
  // "Photo on map" in the region panel (AC-K1, K8, K10).
  import { db, isLive, type Photo, type RegionState } from '../../lib/db/schema';
  import { live } from '../../lib/db/live.svelte';
  import { clearMask, setMask } from '../../lib/db/services';
  import type { CountryEntry, RegionFeature } from '../../lib/geo/load';
  import { t } from '../../lib/i18n/index.svelte';
  import { pieces } from '../../lib/mask/collage';
  import { maskRect } from '../../lib/mask/math';
  import { MAX_PHOTOS, photosOf, toMask } from '../../lib/mask/photos';
  import { fitShape } from '../../lib/mask/shape';
  import { showToast } from '../components/toast.svelte';
  import { photoSrc } from '../photos/photoSrc';
  import MaskDialog from './MaskDialog.svelte';

  interface Props {
    regionId: string;
    place: string;
    feature: RegionFeature;
    entry: CountryEntry | undefined;
    allowed: boolean; // status visited or lived (Mango, 14 Dec 2026)
  }
  let { regionId, place, feature, entry, allowed }: Props = $props();

  const uid = $props.id();
  const data = live(
    () => regionId,
    async () => {
      const row = await db.regions.get(regionId);
      const mask = isLive<RegionState>(row) ? row.mask : undefined;
      const found = await db.photos.bulkGet(mask ? photosOf(mask).map((m) => m.photoId) : []);
      return { mask, photos: found.filter((p): p is Photo => isLive<Photo>(p)) };
    },
  );
  const mask = $derived(data.current?.mask);
  const photos = $derived(data.current?.photos ?? []);
  const P = 112;
  const shape = $derived(fitShape(entry, feature, P, 4));
  // missing photos are left out, as on the map
  const shown = $derived.by(() => {
    const list = (mask ? photosOf(mask) : []).flatMap((m) => {
      const p = photos.find((x) => x.id === m.photoId);
      return p ? [{ m, p }] : [];
    });
    const parts =
      list.length > 1 ? pieces(shape.rings, mask?.collage?.layout ?? 'grid', list.length) : [shape];
    return list.map(({ m, p }, i) => ({
      m,
      d: parts[i].d,
      rect: maskRect(parts[i].b, { w: p.width, h: p.height }, m),
    }));
  });

  let open = $state<'pick' | 'add' | 'edit' | null>(null);
  let opener: HTMLElement | null = null;
  function show(step: 'pick' | 'add' | 'edit', e: MouseEvent) {
    opener = e.currentTarget as HTMLElement;
    open = step;
  }
  function closed() {
    open = null;
    // the button may be gone (e.g. "choose" became "adjust"): fall back to the section
    requestAnimationFrame(() =>
      (opener?.isConnected ? opener : document.getElementById(`${uid}-h`))?.focus(),
    );
  }

  // after removing, focus moves to "Choose photo" once it is drawn (the pressed button is gone)
  let chooseBtn: HTMLButtonElement | undefined = $state();
  let refocus = $state(false);
  $effect(() => {
    if (refocus && data.current && !data.current.mask) {
      (chooseBtn ?? document.getElementById(`${uid}-h`))?.focus();
      refocus = false;
    }
  });

  let confirm: HTMLDialogElement;
  async function remove() {
    if (photos.some((p) => !p.tripId)) return confirm.showModal(); // deleted with it: ask first
    const had = photos;
    const before = await clearMask(regionId).catch(() => undefined);
    refocus = !!before; // only once it really left
    // a photo already missing before cannot come back; the others can
    const undo =
      before &&
      toMask(
        photosOf(before).filter((m) => had.some((p) => p.id === m.photoId)),
        before.collage?.layout,
      );
    if (!undo) return;
    showToast(t('mask.removed', { place }), {
      label: t('common.undo'),
      run: () =>
        setMask(regionId, undo).then(
          () => {},
          () => showToast(t('mask.failed')),
        ),
    });
  }
  async function removeConfirmed() {
    confirm.close();
    await clearMask(regionId).then(
      () => (refocus = true),
      () => showToast(t('mask.failed')),
    );
  }
</script>

<section class="mask" aria-labelledby="{uid}-h">
  <h3 id="{uid}-h" tabindex="-1">{t('mask.section')}</h3>
  {#if data.current && !allowed}
    <!-- the photo is kept, only hidden: changing the status back shows it again -->
    <p class="none" role="status">
      {t(!mask ? 'mask.needsVisit' : photos.length ? 'mask.hiddenByStatus' : 'mask.missing')}
    </p>
    {#if mask}<button class="btn choose" onclick={remove}>{t('mask.remove')}</button>{/if}
  {:else if data.current}
    {#if mask && photos.length}
      <svg
        class="preview"
        viewBox="0 0 {P} {P}"
        role="img"
        aria-label={t('mask.preview', { place })}
      >
        {#each shown as { m, d, rect }, i (`${i}/${m.photoId}`)}
          {#if rect}
            <clipPath id="{uid}-c{i}"><path {d} /></clipPath>
            <g clip-path="url(#{uid}-c{i})">
              <image
                x={rect.x}
                y={rect.y}
                width={rect.w}
                height={rect.h}
                preserveAspectRatio="none"
                transform={m.rotation ? `rotate(${m.rotation} ${rect.cx} ${rect.cy})` : undefined}
                {@attach photoSrc(m.photoId, 'thumb')}
              />
            </g>
          {/if}
        {/each}
        <path class="edge" d={shape.d} />
      </svg>
      <div class="buttons">
        <button class="btn" onclick={(e) => show('edit', e)}>{t('mask.adjust')}</button>
        {#if shown.length < 2}
          <button class="btn" onclick={(e) => show('pick', e)}>{t('mask.change')}</button>
        {/if}
        {#if shown.length < MAX_PHOTOS}
          <button class="btn" onclick={(e) => show('add', e)}>{t('mask.add')}</button>
        {/if}
        <button class="btn" onclick={remove}>{t('mask.remove')}</button>
      </div>
    {:else if mask}
      <p class="none">{t('mask.missing')}</p>
      <div class="buttons">
        <button class="btn" onclick={(e) => show('pick', e)}>{t('mask.chooseNew')}</button>
        <button class="btn" onclick={remove}>{t('mask.remove')}</button>
      </div>
    {:else}
      <p class="none">{t('mask.chooseHint')}</p>
      <button class="btn choose" bind:this={chooseBtn} onclick={(e) => show('pick', e)}>
        {t('mask.choose')}
      </button>
    {/if}
  {/if}
</section>

{#if open}
  <MaskDialog
    {regionId}
    {place}
    {feature}
    {entry}
    current={mask}
    start={photos.length ? open : 'pick'}
    onclose={closed}
  />
{/if}

<dialog bind:this={confirm} class="confirm" aria-labelledby="{uid}-ct">
  <h2 id="{uid}-ct">{t('mask.orphanTitle')}</h2>
  <p>{t('mask.orphanBody')}</p>
  <div class="dialog-actions">
    <!-- svelte-ignore a11y_autofocus -->
    <button class="btn" autofocus onclick={() => confirm.close()}>{t('common.cancel')}</button>
    <button class="btn btn-danger" onclick={removeConfirmed}>{t('mask.orphanConfirm')}</button>
  </div>
</dialog>

<style>
  .mask {
    display: grid;
    gap: var(--space-2);
  }
  h3 {
    margin: var(--space-3) 0 0;
    font-size: 15px;
  }
  .choose {
    justify-self: start;
  }
  .preview {
    width: 112px;
    height: 112px;
    background: var(--map-water);
    border-radius: var(--radius);
  }
  .edge {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .none {
    margin: 0;
    color: var(--muted);
  }
  .confirm {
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
