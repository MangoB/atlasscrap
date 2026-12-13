<script lang="ts">
  import ArrowLeft from '@lucide/svelte/icons/arrow-left';
  import Trash from '@lucide/svelte/icons/trash-2';
  import X from '@lucide/svelte/icons/x';
  import { onDestroy, untrack } from 'svelte';
  import TopBar from '../components/TopBar.svelte';
  import MapView from '../map/MapView.svelte';
  import RegionSearch from '../map/RegionSearch.svelte';
  import CompanionsInput from './CompanionsInput.svelte';
  import PartialDateInput from './PartialDateInput.svelte';
  import { loadPlaces, type Place } from '../map/search-index';
  import { showToast } from '../components/toast.svelte';
  import { prefs } from '../prefs.svelte';
  import { mapHash, navigate } from '../router.svelte';
  import { checkTripDates, displayYear, parsePartial } from '../../lib/dates';
  import { db, isLive, type Trip } from '../../lib/db/schema';
  import { companionNames, deleteTrip, saveTrip, undoAutoStatus } from '../../lib/db/services';
  import { countryEntry, loadLevel, WORLD_FILE, type Level } from '../../lib/geo/load';
  import { parentOf } from '../../lib/geo/regions';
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
  let createdAt: number | undefined;
  let coverPhotoId: string | undefined;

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
    db.trips.get(id).then((row) => {
      if (!isLive<Trip>(row)) {
        notFound = true;
        return;
      }
      ({ title, startDate, note, createdAt, coverPhotoId } = row);
      endDate = row.endDate ?? '';
      regionIds = [...row.regionIds];
      pickCountry = row.regionIds.map(parentOf).find(Boolean) ?? null;
      companions = [...row.companions];
      lastSaved = snapshot();
      loaded = true;
    });
  }

  const placeName = (rid: string) => {
    const p = places.get(rid);
    return p ? (i18n.locale === 'th' ? p.name_th : p.name_en) : rid;
  };

  const dateError = $derived(checkTripDates(startDate, endDate || undefined));
  const error = $derived<string | null>(
    !regionIds.length ? 'trip.err.regions' : dateError ? `trip.err.${dateError}` : null,
  );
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

  function snapshot() {
    return JSON.stringify([title, regionIds, startDate, endDate, companions, note]);
  }

  $effect(() => {
    const snap = snapshot();
    if (!loaded || notFound || error || snap === lastSaved) return;
    clearTimeout(timer);
    timer = setTimeout(() => save(snap), 500);
  });
  onDestroy(() => {
    // leaving the page within 500 ms still saves the last valid edit
    if (timer && !error && snapshot() !== lastSaved) save(snapshot());
    clearTimeout(timer);
  });

  async function save(snap: string) {
    timer = undefined;
    saveState = 'saving';
    try {
      const changes = await saveTrip({
        id: tripId,
        title: title.trim(),
        startDate,
        ...(endDate ? { endDate } : {}),
        regionIds: $state.snapshot(regionIds),
        companions: $state.snapshot(companions),
        note,
        ...(coverPhotoId ? { coverPhotoId } : {}),
        ...(createdAt ? { createdAt } : {}),
      });
      lastSaved = snap;
      saveState = 'saved';
      if (!exists) {
        exists = true;
        history.replaceState(null, '', `#/trip/${tripId}`); // Back skips the unsaved "new" page
      }
      if (changes.length) {
        showToast(
          t('toast.autoStatus', { names: changes.map((c) => placeName(c.regionId)).join(', ') }),
          {
            label: t('common.undo'),
            run: () => undoAutoStatus(changes),
          },
        );
      }
    } catch {
      saveState = 'failed';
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
  const inTrip = (rid: string) =>
    regionIds.includes(rid) || (!pickEntry && regionIds.some((r) => parentOf(r) === rid));

  // ---- delete ----
  let dialog: HTMLDialogElement;
  let photoCount = $state(0);
  async function askDelete() {
    photoCount = await db.photos.where('tripId').equals(tripId).count();
    dialog.showModal();
  }
  async function confirmDelete() {
    dialog.close();
    clearTimeout(timer);
    lastSaved = snapshot(); // nothing left to autosave
    await deleteTrip(tripId);
    navigate(mapHash(null));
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
  {:else}
    <section class="map-pane" aria-label={t('trip.pickOnMap')}>
      {#if pickLevel}
        <MapView
          level={pickLevel}
          entry={pickEntry}
          label={t('trip.pickOnMap')}
          statusOf={(rid) => (inTrip(rid) ? 'visited' : 'none')}
          statusText={(rid) => (inTrip(rid) ? t('trip.inTrip') : t('trip.notInTrip'))}
          selected={null}
          onselect={toggleRegion}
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
        <p class="save-state" role="status">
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
                onclick={() => removeRegion(rid)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          {/each}
        </ul>
        <RegionSearch onpick={(p) => addRegion(p.id)} />
        {#if !regionIds.length}<p class="error">{t('trip.err.regions')}</p>{/if}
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
      {#if dateError}<p class="error" id="date-error">{t(`trip.err.${dateError}`)}</p>{/if}

      <CompanionsInput value={companions} {suggestions} onchange={(v) => (companions = v)} />

      <div class="field">
        <label for="trip-note">{t('trip.note')}</label>
        <textarea id="trip-note" rows="6" maxlength={LIMITS.note} bind:value={note}></textarea>
        <p class="counter">{t('trip.count', { n: note.length, max: LIMITS.note })}</p>
      </div>

      <div class="photos" aria-disabled={!exists}>
        {#if !exists}{t('trip.photosLater')}{/if}
      </div>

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
    flex: 1;
    min-height: 0;
  }
  .map-pane {
    position: relative;
    min-width: 0;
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
    border-radius: var(--radius);
    box-shadow: var(--shadow-1);
    font-size: 14px;
    color: var(--muted);
  }
  .form {
    display: grid;
    align-content: start;
    gap: var(--space-4);
    padding: var(--space-5);
    overflow: auto;
    background: var(--surface);
    border-left: 1px solid var(--line);
  }
  header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
  }
  h1 {
    margin: 0;
    font-size: 24px;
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
    padding: var(--space-2);
    border: 1px solid var(--control-border);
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
    padding: 0 var(--space-1) 0 var(--space-2);
    background: var(--canvas);
    border-radius: var(--radius-sm);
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
  .photos {
    padding: var(--space-5);
    border: 2px dashed var(--control-border);
    border-radius: var(--radius-lg);
    color: var(--muted);
    text-align: center;
  }
  .photos:empty {
    display: none;
  }
  .delete {
    justify-self: start;
    color: var(--danger);
    border-color: var(--danger);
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
    border: 0;
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-2);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.4);
  }
  .dialog-actions {
    display: flex;
    justify-content: end;
    gap: var(--space-2);
  }
</style>
