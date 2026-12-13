<script lang="ts">
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import TopBar from '../components/TopBar.svelte';
  import MapView from './MapView.svelte';
  import RegionPanel from './RegionPanel.svelte';
  import RegionSearch from './RegionSearch.svelte';
  import Legend from './Legend.svelte';
  import { db, isLive, type Status, type Trip } from '../../lib/db/schema';
  import { compareTrips } from '../../lib/trips';
  import { live } from '../../lib/db/live.svelte';
  import { setRegionStatus } from '../../lib/db/services';
  import { countryEntry, loadLevel, WORLD_FILE, type Level } from '../../lib/geo/load';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { countCountry, countWorld, indexStatuses } from '../../lib/stats/status';
  import { mapHash, navigate } from '../router.svelte';
  import type { Place } from './search-index';

  let { country, region }: { country: string | null; region: string | null } = $props();

  const entry = $derived(countryEntry(country));
  const file = $derived(entry?.file ?? WORLD_FILE);

  let level = $state.raw<Level | null>(null);
  let world = $state.raw<Level | null>(null); // country names for the breadcrumb and labels
  let failed = $state(false);
  let attempt = $state(0);

  $effect(() => {
    const f = file;
    void attempt;
    failed = false;
    let stale = false;
    loadLevel(f).then(
      (l) => !stale && (level = l),
      () => !stale && (failed = true),
    );
    loadLevel(WORLD_FILE).then(
      (w) => (world = w),
      () => {},
    );
    return () => (stale = true);
  });

  const rows = live(
    () => null,
    () => db.regions.toArray(),
  );
  const index = $derived(indexStatuses(rows.current ?? []));
  const regionTrips = live(
    () => region,
    () => (region ? db.trips.where('regionIds').equals(region).toArray() : []),
  );
  const tripList = $derived(
    (regionTrips.current ?? []).filter((r): r is Trip => isLive<Trip>(r)).toSorted(compareTrips),
  );
  const statusOf = (id: string) => (entry ? index.own(id) : index.effective(id));

  const count = $derived.by(() => {
    if (entry) {
      const c = countCountry(index, entry.iso3);
      return t('count.country', {
        x: c.been,
        total: c.total,
        unit: entry.subdivisionLabel[i18n.locale],
        want: c.want,
      });
    }
    const c = countWorld(index);
    return t('count.world', { x: c.countries, other: c.otherTerritories, want: c.want });
  });
  const empty = $derived(
    !entry &&
      rows.current !== undefined &&
      !rows.current.some((r) => 'status' in r && r.status !== 'none'),
  );

  const name = (p: { name_th: string; name_en: string }) =>
    i18n.locale === 'th' ? p.name_th : p.name_en;
  const countryProps = $derived(
    entry && world?.features.find((f) => f.properties.id === entry.iso3)?.properties,
  );
  const selected = $derived(
    level?.features.find((f) => f.properties.id === region)?.properties ?? null,
  );

  let view: MapView | undefined = $state();
  let searchBox: RegionSearch | undefined = $state();

  const select = (id: string) => navigate(mapHash(country, id));
  const drill = (id: string) => countryEntry(id) && navigate(mapHash(id));
  const up = () => entry && navigate(mapHash(null, entry.iso3));
  const close = () => navigate(mapHash(country));
  const setStatus = (id: string, s: Status) => setRegionStatus(id, s);

  function pick(p: Place) {
    navigate(mapHash(p.parent, p.id));
  }

  function onkeydown(e: KeyboardEvent) {
    const el = e.target as HTMLElement;
    if (e.key === '/' && !el.closest('input, textarea, select, [contenteditable]')) {
      e.preventDefault();
      searchBox?.focus();
    }
  }
</script>

<svelte:window {onkeydown} />

<TopBar>
  {#snippet breadcrumb()}
    <ol class="crumbs">
      {#if entry}
        <li><a href={mapHash(null, entry.iso3)}>{t('nav.world')}</a></li>
        <li aria-current="page">{countryProps ? name(countryProps) : entry.iso3}</li>
      {:else}
        <li aria-current="page">{t('nav.world')}</li>
      {/if}
    </ol>
  {/snippet}
  {#snippet search()}
    <RegionSearch bind:this={searchBox} onpick={pick} />
  {/snippet}
</TopBar>

<main class="page">
  <h1 class="visually-hidden">
    {entry && countryProps ? t('map.country', { name: name(countryProps) }) : t('map.world')}
  </h1>
  {#if failed}
    <div class="state" role="alert">
      <p>{t('map.loadError')}</p>
      <button class="btn btn-primary" onclick={() => attempt++}>{t('common.retry')}</button>
    </div>
  {:else if !level}
    <p class="state" role="status">{t('map.loading')}</p>
  {:else}
    <div class="stage">
      <MapView
        bind:this={view}
        {level}
        {entry}
        label={entry && countryProps
          ? t('map.country', { name: name(countryProps) })
          : t('map.world')}
        {statusOf}
        selected={region}
        onselect={select}
        onstatus={setStatus}
        ondrill={drill}
        onup={up}
        onclose={close}
      />
      <button
        class="btn btn-icon reset"
        onclick={() => view?.resetView()}
        aria-label={t('map.reset')}
        title={t('map.reset')}
      >
        <RotateCcw size={20} aria-hidden="true" />
      </button>
      {#if empty}<p class="hint">{t('map.empty')}</p>{/if}
      <Legend {count} />
    </div>
    {#if selected}
      {@const isCountry = !entry}
      <RegionPanel
        place={selected}
        own={index.own(selected.id)}
        shown={statusOf(selected.id)}
        childCount={isCountry ? index.childCounts(selected.id)[statusOf(selected.id)] : 0}
        explore={isCountry && countryEntry(selected.id)
          ? countCountry(index, selected.id)
          : undefined}
        trips={tripList}
        onstatus={(s) => setStatus(selected.id, s)}
        onexplore={() => drill(selected.id)}
        onclose={close}
      />
    {/if}
  {/if}
</main>

<style>
  .page {
    display: flex;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .stage {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  .state {
    flex: 1;
    display: grid;
    place-items: center;
    gap: var(--space-3);
    height: 100%;
    margin: 0;
    color: var(--muted);
  }
  .reset {
    position: absolute;
    top: var(--space-4);
    left: var(--space-4);
    background: var(--surface);
  }
  .hint {
    position: absolute;
    top: var(--space-4);
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    padding: var(--space-2) var(--space-4);
    background: var(--surface);
    border-radius: var(--radius);
    box-shadow: var(--shadow-1);
    pointer-events: none;
  }
  .crumbs {
    display: flex;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .crumbs li + li::before {
    content: '›';
    margin-right: var(--space-2);
    color: var(--muted);
  }
  .crumbs a {
    color: var(--primary);
  }
</style>
