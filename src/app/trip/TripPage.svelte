<script lang="ts">
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Trash from '@lucide/svelte/icons/trash-2';
  import X from '@lucide/svelte/icons/x';
  import { onDestroy, untrack } from 'svelte';
  import TopBar from '../components/TopBar.svelte';
  import MapView from '../map/MapView.svelte';
  import RegionSearch from '../map/RegionSearch.svelte';
  import CompanionsInput from './CompanionsInput.svelte';
  import PartialDateInput from './PartialDateInput.svelte';
  import PhotoSection from '../photos/PhotoSection.svelte';
  import { forgetTrip } from '../photos/uploads.svelte';
  import { ensurePersisted } from '../storage';
  import { loadPlaces, type Place } from '../map/search-index';
  import { showToast } from '../components/toast.svelte';
  import { prefs } from '../prefs.svelte';
  import { mapHash } from '../router.svelte';
  import { checkTripDates, displayYear, parsePartial } from '../../lib/dates';
  import { db, isLive, type Trip } from '../../lib/db/schema';
  import {
    companionNames,
    countMasksOf,
    deleteTrip,
    saveTrip,
    TripGoneError,
    undoAutoStatus,
  } from '../../lib/db/services';
  import { countryEntry, loadLevel, WORLD_FILE, type Level } from '../../lib/geo/load';
  import { isRegionId, parentOf } from '../../lib/geo/regions';
  import { i18n, t, type MessageKey } from '../../lib/i18n/index.svelte';
  import { defaultTitle, LIMITS } from '../../lib/trips';

  let props: { id: string | null; regions: string[] } = $props();
  // read once: App remounts this page (keyed) for another trip
  const { id, regions: initialRegions } = untrack(() => ({ ...props }));

  // A new trip gets its id now but is written only once it is valid (AC-T1).
  const tripId = id ?? crypto.randomUUID();
  let exists = $state(id !== null);
  let loaded = $state(id === null);
  let notFound = $state(false);
  let loadFailed = $state(false);
  let destroyed = false;
  let createdAt: number | undefined;

  let title = $state('');
  let regionIds = $state<string[]>([...initialRegions]);
  let startDate = $state('');
  let endDate = $state('');
  let companions = $state<string[]>([]);
  let note = $state('');

  let places = $state.raw<Map<string, Place>>(new Map());
  let suggestions = $state<string[]>([]);
  loadPlaces().then(
    (list) => (places = new Map(list.map((p) => [p.id, p]))),
    () => {},
  );
  companionNames().then(
    (names) => (suggestions = names),
    () => {},
  );

  if (id) {
    db.trips.get(id).then(
      (row) => {
        if (!isLive<Trip>(row)) {
          notFound = true;
          return;
        }
        if (destroyed) return;
        ({ title, startDate, note, createdAt } = row);
        endDate = row.endDate ?? '';
        regionIds = [...row.regionIds];
        pickCountry = row.regionIds.map(parentOf).find(Boolean) ?? null;
        companions = [...row.companions];
        lastSaved = snapshot();
        restoreDraft();
        loaded = true;
      },
      () => (loadFailed = true),
    );
  }

  const placeName = (rid: string) => {
    const p = places.get(rid);
    return p ? (i18n.locale === 'th' ? p.name_th : p.name_en) : rid;
  };

  // CE is the default now: a Thai year such as 2567 typed out of habit gets a pointer to the setting
  const looksBe = $derived(prefs.era === 'ce' && (parsePartial(startDate)?.year ?? 0) >= 2400);
  const dateError = $derived(checkTripDates(startDate, endDate || undefined));
  const dateKey = $derived(
    dateError === 'start-future' && looksBe
      ? 'trip.err.beYear'
      : dateError
        ? `trip.err.${dateError}`
        : null,
  );
  const error = $derived<string | null>(!regionIds.length ? 'trip.err.regions' : dateKey);
  const example = $derived(
    defaultTitle(
      regionIds.length
        ? regionIds.map(placeName)
        : [i18n.locale === 'th' ? 'เชียงใหม่' : 'Chiang Mai'],
      displayYear(parsePartial(startDate)?.year ?? 2019, i18n.locale, prefs.era),
    ),
  );

  // ---- autosave (AC-T5): 500 ms after the last change, only when valid ----
  type SaveState = 'idle' | 'saving' | 'saved' | 'failed';
  let saveState = $state<SaveState>('idle');
  let lastSaved = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  // the exact values that were valid when the save was scheduled are the ones written
  function snapshot() {
    return JSON.stringify({
      title: title.trim(),
      startDate,
      ...(endDate ? { endDate } : {}),
      regionIds,
      companions,
      note,
    });
  }

  $effect(() => {
    const snap = snapshot();
    clearTimeout(timer); // an edit that makes the form invalid also cancels a pending save
    timer = undefined;
    if (!loaded || notFound || error || snap === lastSaved) return;
    timer = setTimeout(() => save(snap), 500);
  });
  // reload/close within 500 ms: an async save may not finish before the page goes, so the pending
  // edit is also kept in this tab's sessionStorage and applied when the trip opens again
  const DRAFT_KEY = `atlasscrap.draft.${tripId}`;
  function flush() {
    if (!timer || !exists) return;
    clearTimeout(timer);
    const snap = snapshot();
    try {
      // `base` is what was saved when the edit was made: the draft is applied only if it is still so
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ base: lastSaved, snap }));
    } catch {
      // storage blocked or full: the save below is the only attempt
    }
    save(snap);
  }
  /** Removes the kept draft; with `saved`, only if that draft is the edit just saved. */
  function dropDraft(saved?: string) {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw && (saved === undefined || JSON.parse(raw).snap === saved))
        sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // storage blocked: nothing was kept
    }
  }
  function restoreDraft() {
    let raw: string | null;
    try {
      raw = sessionStorage.getItem(DRAFT_KEY);
    } catch {
      return;
    }
    dropDraft();
    if (!raw) return;
    try {
      const { base, snap } = JSON.parse(raw) as { base?: string; snap?: string };
      // saved again since (here or in another tab): the newer data wins, the draft is dropped
      if (base !== lastSaved || typeof snap !== 'string' || snap === lastSaved) return;
      const d = JSON.parse(snap) as Partial<
        Record<'title' | 'startDate' | 'endDate' | 'note', string>
      > & {
        regionIds?: string[];
        companions?: string[];
      };
      // only shapes the form already accepts; saveTrip validates again before writing
      if (typeof d.title === 'string') title = d.title;
      if (typeof d.startDate === 'string') startDate = d.startDate;
      endDate = typeof d.endDate === 'string' ? d.endDate : '';
      if (typeof d.note === 'string') note = d.note;
      if (Array.isArray(d.regionIds) && d.regionIds.every(isRegionId)) regionIds = d.regionIds;
      if (Array.isArray(d.companions) && d.companions.every((c) => typeof c === 'string'))
        companions = d.companions;
    } catch {
      // a broken draft is dropped
    }
  }
  function onVisibility() {
    if (document.visibilityState === 'hidden') flush();
  }
  $effect(() => {
    addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  });
  onDestroy(() => {
    destroyed = true;
    // leaving the page within 500 ms still saves the last valid edit
    if (timer) save(snapshot());
    clearTimeout(timer);
  });

  let saveSeq = 0;
  async function save(snap: string) {
    timer = undefined;
    const seq = ++saveSeq;
    saveState = 'saving';
    try {
      const changes = await saveTrip(
        {
          id: tripId,
          ...JSON.parse(snap),
          ...(createdAt ? { createdAt } : {}),
        },
        undefined,
        { existing: exists },
      );
      lastSaved = snap;
      dropDraft(snap); // saved: that draft is no longer needed (an older save keeps a newer draft)
      ensurePersisted();
      if (seq === saveSeq) saveState = 'saved'; // an older save never hides a newer one's state
      if (!exists && !destroyed) {
        exists = true;
        history.replaceState(null, '', `#/trip/${tripId}`); // Back skips the unsaved "new" page
      }
      if (changes.length) {
        showToast(
          t('toast.autoStatus', { names: changes.map((c) => placeName(c.regionId)).join(', ') }),
          {
            label: t('common.undo'),
            run: () => undoAutoStatus(changes).catch(() => showToast(t('trip.saveFailed'))),
          },
          8000,
          'auto-status',
        );
      }
    } catch (e) {
      if (e instanceof TripGoneError)
        notFound = true; // deleted in another tab
      else if (seq === saveSeq) saveState = 'failed';
    }
  }

  // ---- regions ----
  const addRegion = (rid: string) => {
    if (!regionIds.includes(rid) && regionIds.length < LIMITS.regions)
      regionIds = [...regionIds, rid];
  };
  const removeRegion = (rid: string) => (regionIds = regionIds.filter((r) => r !== rid));
  // a double-click starts with a click: undo that click's toggle when it turns into a drill-down
  let lastToggle: { id: string; at: number; added: boolean } | null = null;
  const toggleRegion = (rid: string) => {
    const added = !regionIds.includes(rid);
    if (added) addRegion(rid);
    else removeRegion(rid);
    lastToggle = { id: rid, at: performance.now(), added };
  };
  const drillPick = (rid: string) => {
    if (!countryEntry(rid)) return;
    if (lastToggle?.id === rid && performance.now() - lastToggle.at < 800) {
      if (lastToggle.added) removeRegion(rid);
      else addRegion(rid);
    }
    lastToggle = null;
    pickCountry = rid;
  };

  // start where the trip is: provinces of the first place's country when we have them
  let pickCountry = $state<string | null>(initialRegions.map(parentOf).find(Boolean) ?? null);
  const pickEntry = $derived(countryEntry(pickCountry));
  let pickLevel = $state.raw<Level | null>(null);
  $effect(() => {
    const file = pickEntry?.file ?? WORLD_FILE;
    let stale = false;
    loadLevel(file).then(
      (l) => !stale && (pickLevel = l),
      () => {},
    );
    return () => (stale = true);
  });
  // world level: a country is "in" (dark) when it is itself in the trip, "partial" (light) when only
  // some of its provinces are; clicking a partial country opens its provinces instead of toggling it
  const hasProvinces = (rid: string) => !pickEntry && regionIds.some((r) => parentOf(r) === rid);
  const pickStatus = (rid: string) =>
    regionIds.includes(rid) ? 'lived' : hasProvinces(rid) ? 'visited' : 'none';
  const pickText = (rid: string) =>
    regionIds.includes(rid)
      ? t('trip.inTrip')
      : hasProvinces(rid)
        ? t('trip.partial')
        : t('trip.notInTrip');
  const onPick = (rid: string) => {
    if (!regionIds.includes(rid) && hasProvinces(rid)) pickCountry = rid;
    else toggleRegion(rid);
  };

  let regionSearch: RegionSearch | undefined = $state();

  // ---- delete ----
  let dialog: HTMLDialogElement;
  let photoCount = $state(0);
  let maskCount = $state(0);
  async function askDelete() {
    const ids = (await db.photos.where('tripId').equals(tripId).primaryKeys()) as string[];
    photoCount = ids.length;
    maskCount = await countMasksOf(ids);
    dialog.showModal();
  }
  async function confirmDelete() {
    dialog.close();
    clearTimeout(timer);
    lastSaved = snapshot(); // nothing left to autosave
    await deleteTrip(tripId);
    forgetTrip(tripId);
    location.replace(mapHash(null)); // replace: Back must not reopen the deleted trip
  }
</script>

<TopBar>
  {#snippet breadcrumb()}
    <a class="back" href={mapHash(null)}>
      <ArrowLeft size={18} aria-hidden="true" />{t('trip.back')}
    </a>
  {/snippet}
</TopBar>

<main class="trip">
  {#if notFound}
    <p class="state">{t('trip.notFound')}</p>
  {:else if loadFailed}
    <p class="state" role="alert">{t('trip.saveFailed')}</p>
  {:else if !loaded}
    <p class="state" role="status">{t('trip.loading')}</p>
  {:else}
    <section class="map-pane" aria-label={t('trip.pickOnMap')}>
      {#if pickLevel}
        <MapView
          level={pickLevel}
          entry={pickEntry}
          label={t('trip.pickOnMap')}
          statusOf={pickStatus}
          statusText={pickText}
          selected={null}
          autofocus={false}
          onselect={onPick}
          ondrill={drillPick}
          onup={() => (pickCountry = null)}
        />
      {/if}
      <p class="pick-hint">
        {#if pickCountry}
          <button class="btn" onclick={() => (pickCountry = null)}>{t('trip.pickBack')}</button>
        {/if}
        {t('trip.pickHint')}
      </p>
    </section>

    <form class="form" onsubmit={(e) => e.preventDefault()}>
      <header>
        <h1>{exists ? t('trip.edit') : t('trip.new')}</h1>
        <!-- visible status only; screen readers hear failures (below), not every pause in typing -->
        <p class="save-state" id="save-state">
          {#if error}
            {t('trip.notSaved', { reason: t(error as MessageKey) })}
          {:else if saveState === 'saving'}
            {t('trip.saving')}
          {:else if saveState === 'saved'}
            {t('trip.saved')}
          {:else if saveState === 'failed'}
            {t('trip.saveFailed')}
          {/if}
        </p>
        {#if saveState === 'failed'}<p class="visually-hidden" role="alert">
            {t('trip.saveFailed')}
          </p>{/if}
        {#if exists}
          {#if error || saveState === 'failed'}
            <!-- leaving now would lose the edit that could not be saved; the reason is beside it -->
            <button type="button" class="btn album" disabled aria-describedby="save-state">
              <BookOpen size={18} aria-hidden="true" />{t('album.open')}
            </button>
          {:else}
            <a class="btn album" href="#/trip/{tripId}/album">
              <BookOpen size={18} aria-hidden="true" />{t('album.open')}
            </a>
          {/if}
        {/if}
      </header>

      <div class="field">
        <label for="trip-title">{t('trip.name')}</label>
        <input
          id="trip-title"
          bind:value={title}
          maxlength={LIMITS.title}
          placeholder={t('trip.namePlaceholder', { example })}
        />
      </div>

      <div class="field">
        <span class="label" id="regions-label">{t('trip.regions')}</span>
        <ul class="chips" aria-labelledby="regions-label">
          {#each regionIds as rid (rid)}
            <li>
              {placeName(rid)}
              <button
                type="button"
                aria-label={t('trip.removeRegion', { name: placeName(rid) })}
                onclick={() => {
                  removeRegion(rid);
                  regionSearch?.focus(); // the removed chip's button is gone: keep focus nearby
                }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          {/each}
        </ul>
        <RegionSearch
          bind:this={regionSearch}
          describedby={regionIds.length ? undefined : 'regions-error'}
          onpick={(p) => addRegion(p.id)}
        />
        {#if !regionIds.length}<p class="error" id="regions-error">{t('trip.err.regions')}</p>{/if}
      </div>

      <PartialDateInput
        id="start"
        legend={t('trip.start')}
        value={startDate}
        era={prefs.era}
        invalid={!!dateError && dateError.startsWith('start')}
        describedby="date-error"
        onchange={(v) => (startDate = v)}
      />
      <PartialDateInput
        id="end"
        legend={t('trip.end')}
        value={endDate}
        era={prefs.era}
        invalid={!!dateError && dateError.startsWith('end')}
        describedby="date-error"
        onchange={(v) => (endDate = v)}
      />
      {#if dateKey}<p class="error" id="date-error">{t(dateKey as MessageKey)}</p>{/if}

      <CompanionsInput value={companions} {suggestions} onchange={(v) => (companions = v)} />

      <div class="field">
        <label for="trip-note">{t('trip.note')}</label>
        <textarea id="trip-note" rows="6" maxlength={LIMITS.note} bind:value={note}></textarea>
        <p class="counter">{t('trip.count', { n: note.length, max: LIMITS.note })}</p>
      </div>

      <PhotoSection {tripId} enabled={exists} />

      {#if exists}
        <button type="button" class="btn delete" onclick={askDelete}>
          <Trash size={18} aria-hidden="true" />{t('trip.delete')}
        </button>
      {/if}
    </form>
  {/if}
</main>

<dialog bind:this={dialog} aria-labelledby="delete-title">
  <h2 id="delete-title">{t('trip.deleteTitle')}</h2>
  <p>{t('trip.deleteBody', { n: photoCount })}</p>
  {#if maskCount}<p>{t('trip.deleteMasks', { n: maskCount })}</p>{/if}
  <div class="dialog-actions">
    <!-- autofocus: the safe choice is focused first -->
    <!-- svelte-ignore a11y_autofocus -->
    <button class="btn" autofocus onclick={() => dialog.close()}>{t('common.cancel')}</button>
    <button class="btn btn-danger" onclick={confirmDelete}>{t('trip.deleteConfirm')}</button>
  </div>
</dialog>

<style>
  .trip {
    display: grid;
    grid-template-columns: 2fr 3fr;
    grid-template-rows: minmax(0, 1fr); /* a short window scrolls the form, not the whole page */
    flex: 1;
    min-height: 0;
  }
  .map-pane {
    position: relative;
    min-width: 0;
    /* the hint card holds the bottom edge */
    --map-zoom-top: var(--space-3);
    --map-zoom-bottom: auto;
  }
  .pick-hint {
    position: absolute;
    left: var(--space-3);
    bottom: var(--space-3);
    right: var(--space-3);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0;
    padding: var(--space-2) var(--space-3);
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-1);
    font-size: 14px;
    color: var(--muted);
  }
  .pick-hint .btn {
    flex: none;
    white-space: nowrap;
  }
  .form {
    display: grid;
    align-content: start;
    gap: var(--space-4);
    position: relative; /* holds the hidden inputs: else they stretch the page */
    padding: var(--space-5);
    overflow: auto;
    background: var(--surface);
    border-left: var(--border-w) solid var(--ink);
  }
  /* narrow screens: map on top, form below, page scrolls */
  @media (max-width: 720px) {
    .trip {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: 48dvh auto;
      overflow: auto;
    }
    .form {
      border-left: 0;
      border-top: var(--border-w) solid var(--ink);
      padding: var(--space-4);
      overflow: visible;
    }
    /* the hint under the map instead of over it */
    .map-pane {
      display: grid;
      grid-template: minmax(0, 1fr) auto / minmax(0, 1fr);
      min-height: 0;
    }
    .pick-hint {
      position: static;
      border-width: var(--border-w) 0 0;
      border-radius: 0;
      box-shadow: none;
      font-size: 12px;
    }
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-height: 44px; /* the album button's: it appears after the first save */
  }
  /* phones: a row of its own, always there, so the fields never move while typing */
  @media (max-width: 720px) {
    .save-state {
      order: 1;
      flex-basis: 100%;
      min-height: 1.65em;
    }
  }
  h1 {
    margin: 0;
    font-size: 28px;
  }
  .save-state,
  .counter {
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
  .counter {
    text-align: right;
  }
  .album {
    margin-left: auto;
  }
  .field {
    display: grid;
    gap: var(--space-1);
  }
  .field > label,
  .label {
    font-weight: 600;
  }
  .field input,
  textarea {
    padding: var(--space-2) var(--space-3);
    border: var(--border-w) solid var(--control-border);
    border-radius: var(--radius);
  }
  textarea {
    resize: vertical;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .chips li {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0 var(--space-1) 0 var(--space-3);
    background: var(--chip-visited);
    border: 1.5px solid var(--ink);
    border-radius: var(--radius-pill);
  }
  .chips button {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 0;
    background: none;
    cursor: pointer;
    color: var(--muted);
  }
  .error {
    margin: 0;
    color: var(--danger);
    font-size: 14px;
  }
  .delete {
    justify-self: start;
    color: var(--danger);
  }
  .back {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--primary);
  }
  .state {
    grid-column: 1 / -1;
    padding: var(--space-5);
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
