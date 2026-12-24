<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import Download from '@lucide/svelte/icons/download';
  import Share2 from '@lucide/svelte/icons/share-2';
  import { onMount } from 'svelte';
  import { live } from '../../lib/db/live.svelte';
  import { placePhotos } from '../../lib/mask/photos';
  import { db, isLive, type Photo, type RegionState, type Trip } from '../../lib/db/schema';
  import { countryEntry, loadLevel, WORLD_FILE, type Level } from '../../lib/geo/load';
  import { i18n, t, tIn, type Locale, type MessageKey } from '../../lib/i18n/index.svelte';
  import {
    loadFonts,
    renderShare,
    shareFileName,
    Stale,
    toBlob,
    type MapArt,
    type Palette,
    type ShareScene,
    type ShareSize,
    type Template,
  } from '../../lib/share/render';
  import { filteredRows, groupByYear, rankCompanions, tripYears } from '../../lib/stats/filter';
  import registry from '../../lib/geo/registry.json';
  import { rankOf } from '../../lib/stats/rank';
  import { countCountry, countWorld, indexStatuses, isBeen } from '../../lib/stats/status';
  import { badges } from '../badges.svelte';
  import Mascot from '../components/Mascot.svelte';
  import { showToast } from '../components/toast.svelte';
  import { loadPlaces, type Place } from '../map/search-index';
  import Seal from '../stats/Seal.svelte';
  import { artImage } from './art';
  import { share } from './share.svelte';

  const TEMPLATES: Template[] = ['passport', 'sticker', 'year'];
  const SIZES: ShareSize[] = ['story', 'square'];
  const LEVELS = [null, ...registry.countries];

  let dialog: HTMLDialogElement;
  let host: HTMLElement;
  let preview: HTMLCanvasElement;

  // options: start from what the user is looking at; nothing is remembered between shares
  let template = $state<Template>('passport');
  let size = $state<ShareSize>('story');
  let level = $state<string | null>(share.level);
  let year = $state<number | null>(null);
  let locale = $state<Locale>(i18n.locale);
  let photos = $state(true);
  let appName = $state(true);
  let withSeals = $state(true);
  let withBuddy = $state(false); // names of friends stay off unless turned on, every time
  let format = $state<'png' | 'jpeg'>('png');

  const rows = live(
    () => null,
    () => db.regions.toArray(),
  );
  const trips = live(
    () => null,
    async () => (await db.trips.toArray()).filter((r): r is Trip => isLive<Trip>(r)),
  );
  const photoMeta = live(
    () => null,
    async () =>
      new Map(
        (await db.photos.toArray())
          .filter((p): p is Photo => isLive<Photo>(p))
          .map((p) => [p.id, p]),
      ),
  );
  let places = $state.raw<Map<string, Place>>(new Map());
  let levels = $state.raw<Map<string, Level>>(new Map());
  let art = $state.raw<{ seals: Map<string, HTMLImageElement>; mascot?: HTMLImageElement }>({
    seals: new Map(),
  });

  const allTrips = $derived(trips.current ?? []);
  const years = $derived(tripYears(allTrips, rows.current ?? []));
  // "my year" is about one year: the newest when none is picked
  const yearUsed = $derived(template === 'year' ? (year ?? years[0] ?? null) : year);
  const entry = $derived(countryEntry(level));
  const anyMask = $derived((rows.current ?? []).some((r) => isLive<RegionState>(r) && !!r.mask));
  const usePhotos = $derived(photos && anyMask);

  const L = (key: MessageKey, p: Record<string, string | number> = {}) => tIn(locale, key, p);

  /** Everything the image shows, worked out from local data and the options. */
  const scene = $derived.by((): Omit<ShareScene, 'scale' | 'photo' | 'colors'> | null => {
    const lv = levels.get(entry?.file ?? WORLD_FILE);
    if (!rows.current || !trips.current || !lv) return null;
    const f = {
      years: yearUsed === null ? null : ([yearUsed, yearUsed] as [number, number]),
      with: null,
    };
    const shown = indexStatuses(
      yearUsed === null ? rows.current : filteredRows(rows.current, allTrips, f),
    );
    const all = indexStatuses(rows.current);
    const status = (id: string) => (entry ? shown.own(id) : shown.effective(id));
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built fresh per derive
    const masks: MapArt['masks'] = new Map();
    if (usePhotos)
      for (const r of rows.current) {
        if (!isLive<RegionState>(r) || !r.mask || !isBeen(status(r.regionId))) continue;
        const list = placePhotos(r.mask, photoMeta.current);
        if (list) masks.set(r.regionId, list);
      }
    let big: string, unit: string, rank: string, extra: string;
    if (entry) {
      const c = countCountry(shown, entry.iso3);
      const name = places.get(entry.iso3);
      big = `${c.been}/${c.total}`;
      unit = name
        ? `${entry.subdivisionLabel[locale]} · ${locale === 'th' ? name.name_th : name.name_en}`
        : entry.subdivisionLabel[locale];
      rank = L(`rank.country.${rankOf('country', c.been, c.total).level}` as MessageKey);
      extra = L('share.extraCountry', { want: countCountry(all, entry.iso3).want });
    } else {
      const c = countWorld(shown);
      big = `${c.countries}/195`;
      unit = L('share.unitWorld');
      rank = L(`rank.world.${rankOf('world', c.countries, 195).level}` as MessageKey);
      extra = L('share.extraWorld', { other: c.otherTerritories, want: countWorld(all).want });
    }
    const sealImgs = withSeals
      ? (badges.list ?? [])
          .filter((b) => b.tier > 0 && art.seals.has(b.id))
          .toSorted((a, b) => b.tier / b.max - a.tier / a.max)
          .map((b) => art.seals.get(b.id)!)
      : [];
    let yearPart: ShareScene['year'];
    if (template === 'year' && yearUsed !== null) {
      const inYear = allTrips.filter((x) => x.year === yearUsed);
      const g = groupByYear(inYear, allTrips)[0];
      const n = g?.trips.length ?? 0;
      const lines = [
        L(n === 1 ? 'share.trip1' : 'share.trips', { n }),
        L(g?.newPlaces === 1 ? 'share.newPlace1' : 'share.newPlaces', { n: g?.newPlaces ?? 0 }),
      ];
      const buddy = rankCompanions(inYear).people[0];
      if (withBuddy && buddy) lines.push(L('share.buddy', { name: buddy.name }));
      const covers = photos
        ? inYear.flatMap((x) => {
            const id = x.coverPhotoId ?? firstPhoto.get(x.id);
            return id && photoMeta.current?.has(id) ? [id] : [];
          })
        : [];
      yearPart = { label: String(yearUsed), lines, polaroids: covers.slice(0, 3) };
    }
    return {
      size,
      template,
      map: { features: lv.features, entry, status, masks },
      title: yearUsed === null ? L('share.titleAll') : L('share.titleYear', { year: yearUsed }),
      big,
      unit,
      rank,
      extra,
      appName: appName ? 'AtlasScrap' : null,
      seals: sealImgs,
      mascot: art.mascot,
      year: yearPart,
    };
  });
  // the first photo of each trip by order (the cover when none is chosen)
  const firstPhoto = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built fresh per derive
    const m = new Map<string, Photo>();
    for (const p of photoMeta.current?.values() ?? [])
      if (p.tripId && (!m.get(p.tripId) || p.order < m.get(p.tripId)!.order)) m.set(p.tripId, p);
    return new Map([...m].map(([k, p]) => [k, p.id]));
  });

  let colors: Palette;
  let ready = $state(false);
  let failed = $state(false);
  let file = $state.raw<File | null>(null); // rendered ahead, so Share runs within the click
  let busy = $state(false);
  const canShare = $derived(
    !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] }),
  );
  const name = $derived(shareFileName(size, yearUsed, usePhotos ? format : 'png'));

  const photoOf = (variant: 'thumb' | 'display') => (id: string) =>
    db.photoBlobs.get([id, variant]).then((r) => r?.blob);

  onMount(() => {
    dialog.showModal();
    const css = getComputedStyle(document.documentElement);
    const v = (k: string) => css.getPropertyValue(`--${k}`).trim();
    colors = {
      ink: v('ink'),
      muted: v('muted'),
      canvas: v('canvas'),
      surface: v('surface'),
      water: v('map-water'),
      none: v('map-none'),
      visited: v('map-visited'),
      lived: v('map-lived'),
      want: v('map-want'),
      wantStripe: v('map-want-stripe'),
      border: v('map-border'),
      countryBorder: v('map-country-border'),
      chipLived: v('chip-lived'),
      chipWant: v('chip-want'),
      blush: v('blush'),
      track: v('track'),
    };
    loadPlaces().then(
      (l) => (places = new Map(l.map((p) => [p.id, p]))),
      () => {},
    );
    (async () => {
      await loadFonts().catch(() => {}); // first: Thai must never fall back to a system font
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- set once into $state.raw
      const seals = new Map<string, HTMLImageElement>();
      for (const b of badges.list ?? [])
        if (b.tier > 0)
          seals.set(
            b.id,
            await artImage(host, Seal, { id: b.id, tier: b.tier, max: b.max, size: 200 }, 200),
          );
      const mascot = await artImage(host, Mascot, { variant: 'wow', size: 200 }, 200);
      art = { seals, mascot };
      ready = true;
    })().catch(() => (ready = true)); // without the art the image is still made
  });

  // the level's shapes (the sharper file where there is one)
  $effect(() => {
    const file = entry ? (entry.hiFile ?? entry.file) : WORLD_FILE;
    const key = entry?.file ?? WORLD_FILE;
    if (levels.has(key)) return;
    loadLevel(file).then(
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- replaced, never mutated
      (lv) => (levels = new Map(levels).set(key, lv)),
      () => (failed = true),
    );
  });

  // preview (thumbs, half size), then the full image in the background, debounced
  let run = 0;
  $effect(() => {
    const s = scene;
    const type = usePhotos ? format : 'png';
    const n = ++run;
    file = null;
    failed = false;
    if (!s || !ready) return;
    const alive = () => n === run;
    const timer = setTimeout(async () => {
      // drawn off screen and copied only when still current: a stale render never shows
      const draft = document.createElement('canvas');
      const full = document.createElement('canvas');
      try {
        await renderShare(draft, { ...s, scale: 0.5, colors, photo: photoOf('thumb'), alive });
        if (!alive()) return;
        preview.width = draft.width;
        preview.height = draft.height;
        preview.getContext('2d')?.drawImage(draft, 0, 0);
        await renderShare(full, { ...s, scale: 1, colors, photo: photoOf('display'), alive });
        const blob = await toBlob(full, type);
        if (alive()) file = new File([blob], name, { type: blob.type });
      } catch (e) {
        if (alive() && !(e instanceof Stale)) failed = true;
      } finally {
        draft.width = draft.height = full.width = full.height = 0; // let iOS free the memory now
      }
    }, 150);
    return () => clearTimeout(timer);
  });

  function download() {
    if (!file) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  }
  async function shareNow() {
    if (!file || busy) return;
    busy = true;
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      // the user closed the share sheet: nothing to say
      if ((e as Error).name !== 'AbortError') {
        showToast(t('share.shareFailed'));
        download();
      }
    } finally {
      busy = false;
    }
  }
  const close = () => dialog.close();
</script>

<dialog
  bind:this={dialog}
  class="share"
  aria-labelledby="share-title"
  onclose={() => (share.open = false)}
>
  <header>
    <h2 id="share-title">{t('share.title')}</h2>
    <button
      class="btn btn-icon"
      onclick={close}
      aria-label={t('common.close')}
      title={t('common.close')}
    >
      <X size={20} aria-hidden="true" />
    </button>
  </header>
  <div class="body">
    <figure class="frame {size}">
      <figcaption class="visually-hidden">{t('share.preview')}</figcaption>
      <canvas bind:this={preview} aria-hidden="true" class={{ hidden: !file && !scene }}></canvas>
      {#if failed}<p role="alert">{t('share.failed')}</p>{:else if !file}<p
          class="wait"
          role="status"
        >
          {t('share.making')}
        </p>{/if}
    </figure>
    <div class="controls">
      <fieldset>
        <legend>{t('share.template')}</legend>
        {#each TEMPLATES as id (id)}
          <button
            class="chip"
            aria-pressed={template === id}
            disabled={id === 'year' && !years.length}
            onclick={() => (template = id)}
          >
            {t(`share.template.${id}`)}
          </button>
        {/each}
      </fieldset>
      <fieldset>
        <legend>{t('share.size')}</legend>
        {#each SIZES as id (id)}
          <button class="chip" aria-pressed={size === id} onclick={() => (size = id)}>
            {t(`share.size.${id}`)}
          </button>
        {/each}
      </fieldset>
      <fieldset>
        <legend>{t('share.map')}</legend>
        {#each LEVELS as c (c?.iso3)}
          <button
            class="chip"
            aria-pressed={level === (c?.iso3 ?? null)}
            onclick={() => (level = c?.iso3 ?? null)}
          >
            {c ? c.name[i18n.locale] : t('share.level.world')}
          </button>
        {/each}
      </fieldset>
      <div class="row">
        <label>
          {t('share.year')}
          <select
            value={yearUsed ?? ''}
            onchange={(e) => {
              const v = (e.currentTarget as HTMLSelectElement).value;
              year = v ? Number(v) : null;
            }}
          >
            {#if template !== 'year'}<option value="">{t('filter.allYears')}</option>{/if}
            {#each years as y (y)}<option value={y}>{y}</option>{/each}
          </select>
        </label>
        <fieldset class="inline">
          <legend>{t('share.language')}</legend>
          <button
            class="chip"
            aria-pressed={locale === 'th'}
            lang="th"
            onclick={() => (locale = 'th')}
          >
            ไทย
          </button>
          <button
            class="chip"
            aria-pressed={locale === 'en'}
            lang="en"
            onclick={() => (locale = 'en')}
          >
            EN
          </button>
        </fieldset>
      </div>
      <div class="checks">
        {#if anyMask || template === 'year'}<label>
            <input type="checkbox" bind:checked={photos} />{t('share.photos')}
          </label>{/if}
        <label><input type="checkbox" bind:checked={withSeals} />{t('share.seals')}</label>
        <label><input type="checkbox" bind:checked={appName} />{t('share.appName')}</label>
        {#if template === 'year'}<label>
            <input type="checkbox" bind:checked={withBuddy} />{t('share.buddyOption')}
          </label>{/if}
        {#if usePhotos}
          <label>
            {t('share.format')}
            <select bind:value={format}>
              <option value="png">PNG</option>
              <option value="jpeg">{t('share.jpeg')}</option>
            </select>
          </label>
        {/if}
      </div>
      {#if usePhotos || (template === 'year' && (photos || withBuddy))}
        <p class="privacy">{t('share.privacy')}</p>
      {/if}
      <div class="actions">
        <button class="btn" onclick={download} disabled={!file}>
          <Download size={18} aria-hidden="true" />{t('share.download')}
        </button>
        {#if canShare}
          <button class="btn btn-primary" onclick={shareNow} disabled={busy}>
            <Share2 size={18} aria-hidden="true" />{t('share.share')}
          </button>
        {/if}
      </div>
    </div>
  </div>
  <div class="art" bind:this={host} aria-hidden="true"></div>
</dialog>

<style>
  .share {
    width: min(1040px, calc(100vw - 2 * var(--space-4)));
    max-height: calc(100dvh - 2 * var(--space-4));
    padding: 0;
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-2);
    background: var(--surface);
    overflow: auto;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-3) var(--space-4);
    border-bottom: var(--border-w) solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: 22px;
  }
  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(300px, 1.1fr);
    gap: var(--space-5);
    padding: var(--space-4) var(--space-5) var(--space-5);
  }
  .frame {
    position: relative;
    margin: 0;
    display: grid;
    place-items: center;
    min-height: 240px;
    background: var(--canvas);
    border-radius: var(--radius-lg);
    padding: var(--space-3);
  }
  canvas {
    display: block;
    max-width: 100%;
    max-height: 62dvh;
    width: auto;
    height: auto;
    border-radius: var(--radius);
    box-shadow: var(--shadow-1);
  }
  canvas.hidden {
    visibility: hidden;
  }
  .wait {
    position: absolute;
    margin: 0;
    padding: var(--space-1) var(--space-3);
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    font-family: var(--font-head);
    font-weight: 600;
  }
  .controls {
    display: grid;
    align-content: start;
    gap: var(--space-3);
  }
  fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    width: 100%;
    margin-bottom: var(--space-1);
    font-family: var(--font-head);
    font-weight: 600;
  }
  fieldset.inline legend {
    width: auto;
    margin: 0 var(--space-2) 0 0;
    float: left;
    line-height: 36px;
  }
  .chip {
    min-height: 36px;
    padding: 0 var(--space-3);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    cursor: pointer;
  }
  .chip[aria-pressed='true'] {
    background: var(--ink);
    color: var(--surface);
  }
  .chip:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .row,
  .checks {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-5);
  }
  label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  select {
    min-height: 36px;
    font: inherit;
    border: var(--border-w) solid var(--control-border);
    border-radius: var(--radius-sm);
    padding: 0 var(--space-2);
    background: var(--surface);
  }
  input[type='checkbox'] {
    width: 20px;
    height: 20px;
    accent-color: var(--primary);
  }
  .privacy {
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding-top: var(--space-2);
  }
  .actions .btn {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
  }
  /* the art is rendered here with the page CSS, then copied to images; never seen */
  .art {
    position: fixed;
    left: -10000px;
    top: 0;
    width: 200px;
    pointer-events: none;
  }
  @media (max-width: 760px) {
    .share {
      width: 100vw;
      max-width: 100vw;
      height: 100dvh;
      max-height: 100dvh;
      border-radius: 0;
      border: 0;
    }
    .body {
      grid-template-columns: 1fr;
      padding: var(--space-3) var(--space-4) 0;
    }
    canvas {
      max-height: 42dvh;
    }
    .actions {
      position: sticky;
      bottom: 0;
      padding: var(--space-3) 0;
      background: var(--surface);
    }
  }
</style>
