<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import Plus from '@lucide/svelte/icons/plus';
  import type { Status } from '../../lib/db/schema';
  import {
    countryEntry,
    type CountryEntry,
    type RegionFeature,
    type RegionProps,
  } from '../../lib/geo/load';
  import MaskSection from '../mask/MaskSection.svelte';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import type { CountryCounts } from '../../lib/stats/status';
  import type { Trip } from '../../lib/db/schema';
  import { displayYear } from '../../lib/dates';
  import { defaultTitle } from '../../lib/trips';
  import { prefs } from '../prefs.svelte';
  import { loadPlaces, type Place } from './search-index';
  import Mascot from '../components/Mascot.svelte';

  interface Props {
    place: RegionProps;
    own: Status;
    shown: Status; // effective status (country = max with its provinces)
    childCount: number; // provinces that raise `shown` above `own`
    explore?: CountryCounts; // set at world level for countries with province data
    trips: Trip[]; // newest first
    feature?: RegionFeature; // its shape, for the photo on the map (Phase 2)
    level?: CountryEntry; // the projection of the level it is drawn in (undefined = world)
    photoAllowed: boolean; // visited or lived: only those show a photo on the map
    onstatus: (s: Status) => void;
    onexplore: () => void;
    onclose: () => void;
  }
  let {
    place,
    own,
    shown,
    childCount,
    explore,
    trips,
    feature,
    level,
    photoAllowed,
    onstatus,
    onexplore,
    onclose,
  }: Props = $props();

  const STATUSES: Status[] = ['visited', 'lived', 'want', 'none'];
  const unit = $derived(countryEntry(place.id)?.subdivisionLabel[i18n.locale] ?? '');
  const [main, other] = $derived(
    i18n.locale === 'th' ? [place.name_th, place.name_en] : [place.name_en, place.name_th],
  );
  // untitled trips use the same suggested name as the trip editor (all of the trip's places)
  let places = $state.raw<Map<string, Place>>(new Map());
  loadPlaces().then(
    (list) => (places = new Map(list.map((p) => [p.id, p]))),
    () => {},
  );
  const tripName = (trip: Trip, year: number) =>
    trip.title ||
    defaultTitle(
      (places.size ? trip.regionIds : [place.id]).map((id) => {
        const p = id === place.id ? place : places.get(id);
        return p ? (i18n.locale === 'th' ? p.name_th : p.name_en) : main;
      }),
      year,
    );
</script>

<aside aria-labelledby="panel-title">
  <header>
    <div>
      <h2 id="panel-title">{main}</h2>
      <p class="other" lang={i18n.locale === 'th' ? 'en' : 'th'}>{other}</p>
    </div>
    <button
      class="btn btn-icon"
      onclick={onclose}
      aria-label={t('common.close')}
      title={t('common.close')}
    >
      <X size={20} aria-hidden="true" />
    </button>
  </header>

  <fieldset>
    <legend>{t('panel.status')}</legend>
    {#each STATUSES as s (s)}
      <label class="status {s}">
        <input
          type="radio"
          name="status"
          value={s}
          checked={own === s}
          onchange={() => onstatus(s)}
        />
        <span class="swatch" aria-hidden="true"></span>
        {t(`status.${s}`)}
      </label>
    {/each}
  </fieldset>
  {#if shown !== own && childCount}
    <p class="derived">
      {t('panel.derived', { status: t(`status.${shown}`), n: childCount, unit })}
    </p>
  {/if}

  {#if feature}<MaskSection
      regionId={place.id}
      place={main}
      {feature}
      entry={level}
      allowed={photoAllowed}
    />{/if}

  <section class="trips" aria-labelledby="panel-trips">
    <h3 id="panel-trips">{t('panel.trips')}</h3>
    {#if trips.length}
      <ul>
        {#each trips as trip (trip.id)}
          {@const year = displayYear(trip.year, i18n.locale, prefs.era)}
          <li>
            <a href="#/trip/{trip.id}">{tripName(trip, year)}</a>
            <span class="year">{year}</span>
          </li>
        {/each}
      </ul>
    {:else}
      <div class="empty">
        <Mascot variant="sleepy" size={36} />
        <p class="none">{t('panel.noTrips')}</p>
      </div>
    {/if}
  </section>

  <div class="actions">
    {#if explore}
      <button class="btn" onclick={onexplore}>
        {t('panel.explore', { unit, x: explore.been, total: explore.total })}
      </button>
    {/if}
    <a class="btn" href="#/trip/new?regions={encodeURIComponent(place.id)}">
      <Plus size={18} aria-hidden="true" />
      {t('panel.newTrip')}
    </a>
  </div>
</aside>

<style>
  /* beside the map, not over it: the selected region always stays visible */
  aside {
    flex: none;
    width: 360px;
    overflow: auto;
    padding: var(--space-4) var(--space-5);
    background: var(--surface);
    border-left: var(--border-w) solid var(--ink);
  }
  /* narrow screens: a bottom sheet over the lower half, the map keeps its full width */
  @media (max-width: 700px) {
    aside {
      position: absolute;
      inset: auto 0 0;
      width: auto;
      max-height: 50%;
      padding: var(--space-4);
      border: var(--border-w) solid var(--ink);
      border-bottom: 0;
      border-radius: var(--radius-xl) var(--radius-xl) 0 0;
      z-index: 5;
    }
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: start;
    gap: var(--space-2);
  }
  h2 {
    margin: 0;
    font-size: 26px;
  }
  .other {
    margin: 0;
    color: var(--muted);
  }
  fieldset {
    margin: var(--space-4) 0 0;
    padding: 0;
    border: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }
  legend {
    margin-bottom: var(--space-2);
    font-weight: 600;
  }
  .status {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 52px;
    padding: var(--space-2) var(--space-3);
    border: var(--border-w) solid var(--control-border);
    border-radius: var(--radius);
    font-weight: 600;
    cursor: pointer;
    transition:
      transform 120ms,
      box-shadow 120ms;
  }
  .status input {
    accent-color: var(--primary);
    margin: 0;
  }
  @media (hover: hover) {
    .status:hover {
      border-color: var(--ink);
      background: var(--soft);
    }
  }
  .status:has(input:checked) {
    border-color: var(--ink);
    box-shadow: var(--shadow-1);
    transform: translate(-1px, -1px);
  }
  .visited:has(input:checked) {
    background: var(--chip-visited);
  }
  .lived:has(input:checked) {
    background: var(--chip-lived);
  }
  .want:has(input:checked) {
    background: var(--chip-want);
  }
  .swatch {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    border: 1.5px solid var(--ink);
    background: var(--map-none);
  }
  .visited .swatch {
    background: var(--map-visited);
  }
  .lived .swatch {
    background: var(--map-lived);
  }
  .want .swatch {
    background: repeating-linear-gradient(
      45deg,
      var(--map-want) 0 3px,
      var(--map-want-stripe) 3px 4.5px
    );
  }
  .derived {
    margin: var(--space-2) 0 0;
    color: var(--muted);
    font-size: 14px;
  }
  .trips h3 {
    margin: var(--space-4) 0 var(--space-2);
    font-size: 18px;
  }
  .trips ul {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .trips li {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .trips a {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--primary);
  }
  .year,
  .none {
    color: var(--muted);
    font-size: 14px;
  }
  .none {
    margin: 0;
  }
  .empty {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin-top: var(--space-4);
  }
  a.btn {
    color: var(--ink);
    text-decoration: none;
  }
</style>
