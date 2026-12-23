<script lang="ts">
  // "Photo on map" in the region panel (AC-K1, K8, K10).
  import { db, isLive, type Photo, type RegionState } from '../../lib/db/schema';
  import { live } from '../../lib/db/live.svelte';
  import { clearMask, setMask } from '../../lib/db/services';
  import type { CountryEntry, RegionFeature } from '../../lib/geo/load';
  import { t } from '../../lib/i18n/index.svelte';
  import { maskRect } from '../../lib/mask/math';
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
      const photo = mask ? await db.photos.get(mask.photoId) : undefined;
      return { mask, photo: isLive<Photo>(photo) ? photo : undefined };
    },
  );
  const mask = $derived(data.current?.mask);
  const photo = $derived(data.current?.photo);
  const P = 112;
  const shape = $derived(fitShape(entry, feature, P, 4));
  const rect = $derived(
    mask && photo ? maskRect(shape.b, { w: photo.width, h: photo.height }, mask) : null,
  );

  let open = $state<'pick' | 'edit' | null>(null);
  let opener: HTMLElement | null = null;
  function show(step: 'pick' | 'edit', e: MouseEvent) {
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
    if (photo && !photo.tripId) return confirm.showModal(); // deleted with it: ask first
    const before = await clearMask(regionId).catch(() => undefined);
    refocus = !!before; // only once it really left
    if (!before || !photo) return; // a missing photo: nothing to undo
    showToast(t('mask.removed', { place }), {
      label: t('common.undo'),
      run: () =>
        setMask(regionId, before).then(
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
      {t(!mask ? 'mask.needsVisit' : photo ? 'mask.hiddenByStatus' : 'mask.missing')}
    </p>
    {#if mask}<button class="btn choose" onclick={remove}>{t('mask.remove')}</button>{/if}
  {:else if data.current}
    {#if mask && photo}
      <svg
        class="preview"
        viewBox="0 0 {P} {P}"
        role="img"
        aria-label={t('mask.preview', { place })}
      >
        <clipPath id="{uid}-c"><path d={shape.d} /></clipPath>
        {#if rect}
          <g clip-path="url(#{uid}-c)">
            {#key photo.id}
              <image
                x={rect.x}
                y={rect.y}
                width={rect.w}
                height={rect.h}
                preserveAspectRatio="none"
                transform={mask.rotation
                  ? `rotate(${mask.rotation} ${rect.cx} ${rect.cy})`
                  : undefined}
                {@attach photoSrc(photo.id, 'thumb')}
              />
            {/key}
          </g>
        {/if}
        <path class="edge" d={shape.d} />
      </svg>
      <div class="buttons">
        <button class="btn" onclick={(e) => show('edit', e)}>{t('mask.adjust')}</button>
        <button class="btn" onclick={(e) => show('pick', e)}>{t('mask.change')}</button>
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
    start={open === 'edit' && photo ? 'edit' : 'pick'}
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
