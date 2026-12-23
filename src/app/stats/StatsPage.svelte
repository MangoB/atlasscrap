<script lang="ts">
  import TopBar from '../components/TopBar.svelte';
  import Mascot from '../components/Mascot.svelte';
  import Overview from './Overview.svelte';
  import Timeline from './Timeline.svelte';
  import YearChips from './YearChips.svelte';
  import StampBook from './StampBook.svelte';
  import { badges } from '../badges.svelte';
  import { db, isLive, type Photo, type RegionState, type Trip } from '../../lib/db/schema';
  import { isKnownRegion } from '../../lib/geo/regions';
  import { live } from '../../lib/db/live.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { filteredRows, isFiltered, tripMatches, tripYears } from '../../lib/stats/filter';
  import { indexStatuses } from '../../lib/stats/status';
  import { loadPlaces, type Place } from '../map/search-index';
  import { filter } from '../filter.svelte';
  import Share2 from '@lucide/svelte/icons/share-2';
  import { openShare } from '../share/share.svelte';
  import type { StatsTab } from '../router.svelte';

  const TABS: StatsTab[] = ['overview', 'book', 'timeline'];
  let { tab: asked }: { tab: StatsTab } = $props();
  const tab = $derived(TABS.includes(asked) ? asked : 'overview');

  const rows = live(
    () => null,
    () => db.regions.toArray(),
  );
  const trips = live(
    () => null,
    async () => (await db.trips.toArray()).filter((r): r is Trip => isLive<Trip>(r)),
  );
  // cover per trip: the chosen one, else the first photo by order (metadata only, no blobs)
  const covers = live(
    () => null,
    async () => {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built fresh per query
      const best = new Map<string, Photo>();
      for (const p of await db.photos.toArray()) {
        if (!isLive<Photo>(p) || !p.tripId) continue;
        const had = best.get(p.tripId);
        if (!had || p.order < had.order) best.set(p.tripId, p);
      }
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built fresh per query
      const out = new Map([...best].map(([trip, p]) => [trip, p.id]));
      // a cover the user chose wins (setCover)
      for (const tr of await db.trips.toArray())
        if (isLive<Trip>(tr) && tr.coverPhotoId && best.has(tr.id)) out.set(tr.id, tr.coverPhotoId);
      return out;
    },
  );
  let places = $state.raw<Map<string, Place>>(new Map());
  loadPlaces().then(
    (list) => (places = new Map(list.map((p) => [p.id, p]))),
    () => {}, // names fall back to ids
  );

  const allTrips = $derived(trips.current ?? []);
  const shownTrips = $derived(allTrips.filter((x) => tripMatches(x, filter)));
  const index = $derived(
    indexStatuses(
      isFiltered(filter)
        ? filteredRows(rows.current ?? [], allTrips, filter)
        : (rows.current ?? []),
    ),
  );
  const want = $derived(
    (rows.current ?? []).filter(
      (r) => isLive<RegionState>(r) && r.status === 'want' && isKnownRegion(r.regionId),
    ).length,
  );
  const ready = $derived(rows.current !== undefined && trips.current !== undefined);
  const empty = $derived(
    ready &&
      !allTrips.length &&
      !(rows.current ?? []).some((r) => 'status' in r && r.status !== 'none'),
  );

  let tabEls: HTMLAnchorElement[] = $state([]);
  function onTabKey(e: KeyboardEvent, i: number) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + TABS.length) % TABS.length;
    tabEls[next]?.focus();
    tabEls[next]?.click();
  }
</script>

<TopBar />
<main class="page">
  <header class="head">
    <h1>{t('stats.title')}</h1>
    {#if !empty}
      <button class="btn share" onclick={() => openShare()}>
        <Share2 size={18} aria-hidden="true" />{t('share.open')}
      </button>
    {/if}
    <!-- tabs are links, so Back returns to the previous tab -->
    <div class="tabs" role="tablist" aria-label={t('stats.tabs')}>
      {#each TABS as id, i (id)}
        <a
          bind:this={tabEls[i]}
          role="tab"
          id="tab-{id}"
          href="#/stats?tab={id}"
          aria-selected={tab === id}
          aria-controls={id === tab && (!empty || tab === 'book') ? `panel-${id}` : undefined}
          tabindex={tab === id ? 0 : -1}
          onkeydown={(e) => onTabKey(e, i)}
        >
          {t(`stats.tab.${id}`)}
        </a>
      {/each}
    </div>
  </header>

  {#if !ready}
    <p role="status">{t('map.loading')}</p>
  {:else if empty && tab !== 'book'}
    <div class="empty sticker">
      <Mascot variant="wave" size={64} />
      <p>{t('stats.empty')}</p>
      <a class="btn btn-primary" href="#/map">{t('stats.toMap')}</a>
    </div>
  {:else}
    {#if tab !== 'book'}
      <YearChips years={tripYears(allTrips, rows.current ?? [])} />
      {#if isFiltered(filter)}<p class="note">{t('stats.filterNote')}</p>{/if}
    {/if}
    <div id="panel-{tab}" role="tabpanel" aria-labelledby="tab-{tab}">
      {#if tab === 'book'}
        {#if badges.list}<StampBook list={badges.list} />{/if}
      {:else if tab === 'timeline'}
        <Timeline trips={shownTrips} all={allTrips} {places} covers={covers.current ?? new Map()} />
      {:else}
        <Overview {index} trips={shownTrips} {places} {want} />
      {/if}
    </div>
  {/if}
</main>

<style>
  .page {
    flex: 1;
    overflow: auto;
    padding: var(--space-5) var(--space-4) var(--space-6);
    background: var(--canvas);
  }
  .page > :global(*) {
    max-width: 1440px;
    margin-inline: auto;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin-bottom: var(--space-4);
  }
  h1 {
    margin: 0;
    font-size: 2rem;
  }
  .tabs {
    display: inline-flex;
    max-width: 100%;
    overflow: auto hidden;
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    box-shadow: var(--shadow-1);
  }
  .tabs a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 var(--space-4);
    color: var(--ink);
    font-family: var(--font-head);
    font-weight: 600;
    text-decoration: none;
  }
  .tabs a[aria-selected='true'] {
    background: var(--primary);
    color: var(--on-primary);
  }
  .note {
    color: var(--muted);
    margin: 0 auto var(--space-3);
  }
  .empty {
    display: grid;
    justify-items: center;
    gap: var(--space-3);
    max-width: 480px;
    margin: var(--space-6) auto;
    padding: var(--space-5);
    text-align: center;
  }
  .empty p {
    margin: 0;
  }
  @media (max-width: 700px) {
    h1 {
      font-size: 1.5rem;
    }
    .tabs a {
      padding: 0 var(--space-3);
      font-size: 0.9375rem;
      white-space: nowrap;
    }
  }
</style>
