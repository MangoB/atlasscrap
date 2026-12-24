<script lang="ts">
  import { tick } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Mascot from '../components/Mascot.svelte';
  import TopBar from '../components/TopBar.svelte';
  import { photosOf, placePhotos, type PlacePhotos } from '../../lib/mask/photos';
  import MapView from './MapView.svelte';
  import RegionPanel from './RegionPanel.svelte';
  import RegionSearch from './RegionSearch.svelte';
  import Legend, { markedByUser } from './Legend.svelte';
  import {
    db,
    isLive,
    type Photo,
    type RegionState,
    type Status,
    type Trip,
  } from '../../lib/db/schema';
  import { prefs, setMapDisplay } from '../prefs.svelte';
  import type { MapDisplay } from '../../lib/db/services';
  import { compareTrips } from '../../lib/trips';
  import { live } from '../../lib/db/live.svelte';
  import { setRegionStatus } from '../../lib/db/services';
  import {
    countryEntry,
    loadLevel,
    WORLD_FILE,
    type CountryEntry,
    type Level,
  } from '../../lib/geo/load';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { countCountry, countWorld, indexStatuses, isBeen } from '../../lib/stats/status';
  import { filteredRows, isFiltered, tripYears } from '../../lib/stats/filter';
  import { filter } from '../filter.svelte';
  import FilterBar from './FilterBar.svelte';
  import { mapHash, navigate, parseHash } from '../router.svelte';
  import { showToast } from '../components/toast.svelte';
  import { ensurePersisted } from '../storage';
  import {
    LAST_BACKUP_KEY,
    LAST_IMPORT_KEY,
    shouldRemind,
    SNOOZE,
    SNOOZE_KEY,
  } from '../../lib/backup/reminder';
  import BackupReminder from './BackupReminder.svelte';
  import Welcome from './Welcome.svelte';

  const narrow = new MediaQuery('max-width: 700px');
  const short = new MediaQuery('max-height: 500px');
  const tight = new MediaQuery('max-width: 1500px'); // with the panel open the full card covers places
  const WELCOME_KEY = 'welcomeDismissed';
  import type { Place } from './search-index';

  let { country, region }: { country: string | null; region: string | null } = $props();

  const entry = $derived(countryEntry(country));
  const file = $derived(entry?.file ?? WORLD_FILE);

  // the level and the entry it was loaded for change together (never old shapes in a new projection)
  let loaded = $state.raw<{ file: string; entry: CountryEntry | undefined; level: Level } | null>(
    null,
  );
  const level = $derived(loaded?.file === file ? loaded.level : null);
  let world = $state.raw<Level | null>(null); // country names for the breadcrumb and labels
  let failed = $state(false);
  let attempt = $state(0);

  $effect(() => {
    const f = file;
    void attempt;
    failed = false;
    let stale = false;
    const e = entry;
    loadLevel(f).then(
      (l) => !stale && (loaded = { file: f, entry: e, level: l }),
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
  // all trips, for the year/companion filter (years to pick from and the filtered view)
  const allTrips = live(
    () => null,
    async () => (await db.trips.toArray()).filter((r): r is Trip => isLive<Trip>(r)),
  );
  const filtering = $derived(isFiltered(filter));
  const filterYears = $derived(tripYears(allTrips.current ?? [], rows.current ?? []));
  // what the map and the counter show: with a filter, only places of matching trips
  const shown = $derived(
    filtering
      ? indexStatuses(filteredRows(rows.current ?? [], allTrips.current ?? [], filter))
      : index,
  );
  // photos on the map: the region rows already hold the masks; the photos give their sizes
  const maskPhotos = live(
    () => null,
    async () => {
      const ids = (await db.regions.toArray()).flatMap((r) =>
        isLive<RegionState>(r) && r.mask ? photosOf(r.mask).map((p) => p.photoId) : [],
      );
      const photos = await db.photos.bulkGet([...new Set(ids)]);
      return new Map(photos.filter((p): p is Photo => isLive<Photo>(p)).map((p) => [p.id, p]));
    },
  );
  const masks = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built fresh on each derive, never mutated after
    const out = new Map<string, PlacePhotos>();
    for (const r of rows.current ?? []) {
      if (!isLive<RegionState>(r) || !r.mask) continue;
      if (!isBeen(shown.effective(r.regionId))) continue; // kept, but shown only once been there
      // missing photos are left out; with none left the place shows its colour
      const list = placePhotos(r.mask, maskPhotos.current);
      if (list) out.set(r.regionId, list);
    }
    return out;
  });
  const DISPLAYS: MapDisplay[] = ['both', 'photo', 'color'];
  const regionTrips = live(
    () => region,
    () => (region ? db.trips.where('regionIds').equals(region).toArray() : []),
  );
  const tripList = $derived(
    (regionTrips.current ?? []).filter((r): r is Trip => isLive<Trip>(r)).toSorted(compareTrips),
  );
  // follows the level on screen (which can lag the route while the next level loads)
  const statusOf = (id: string) => (loaded?.entry ? index.own(id) : index.effective(id));
  const shownOf = (id: string) => (loaded?.entry ? shown.own(id) : shown.effective(id));

  const progress = $derived.by(() => {
    if (entry) {
      const c = countCountry(shown, entry.iso3);
      return {
        scale: 'country' as const,
        x: c.been,
        total: c.total,
        text: t('count.country', {
          x: c.been,
          total: c.total,
          unit: entry.subdivisionLabel[i18n.locale],
          want: countCountry(index, entry.iso3).want, // want has no year
        }),
      };
    }
    const c = countWorld(shown);
    return {
      scale: 'world' as const,
      x: c.countries,
      total: 195,
      text: t('count.world', {
        x: c.countries,
        other: c.otherTerritories,
        want: countWorld(index).want, // want has no year
      }),
    };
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
  async function drill(id: string) {
    const target = countryEntry(id);
    if (!target || entry) return;
    // prefetch during the flight; not awaited: the old level stays up with a loading hint until it lands
    loadLevel(target.file).catch(() => {});
    const from = location.hash;
    await view?.flyTo(id);
    // the user went elsewhere (Esc, Back, another link) during the flight: don't yank them
    if (location.hash !== from) return view?.cancelTransition();
    navigate(mapHash(id));
  }
  function up() {
    if (!entry) return;
    view?.zoomOutNext(entry.iso3);
    navigate(mapHash(null, entry.iso3));
  }
  const close = () => navigate(mapHash(country));
  const focusMap = () =>
    document.querySelector<SVGPathElement>('.stage path.region[tabindex="0"]')?.focus();
  const setStatus = (id: string, s: Status) => {
    const before = statusOf(id); // what the map shows: a country can count through its provinces
    markedByUser(); // before the write: the count can update before the promise resolves
    return setRegionStatus(id, s).then(
      () => {
        // a new or changed stamp; confetti only when the place starts counting
        // under a year filter the place may stay hidden: no stamp on a blank region
        if (s !== 'none' && s !== before && !filtering)
          view?.stamp(id, s, isBeen(s) && !isBeen(before));
        ensurePersisted();
      },
      () => showToast(t('map.statusFailed')),
    );
  };

  // ---- first run (AC-F1) and backup reminder (AC-B5); both read device-only settings
  const notices = live(
    () => 0,
    async () => {
      const get = async (key: string) => (await db.settings.get(key))?.value as number | undefined;
      const newest = await Promise.all(
        [db.regions, db.trips, db.photos, db.companions].map(
          async (tb) =>
            ((await tb.orderBy('updatedAt').last()) as { updatedAt: number } | undefined)
              ?.updatedAt,
        ),
      );
      const changes = [...newest, await get(LAST_IMPORT_KEY)].filter(
        (n): n is number => n !== undefined,
      );
      return {
        welcome: !(await db.settings.get(WELCOME_KEY)),
        lastBackupAt: await get(LAST_BACKUP_KEY),
        snoozedUntil: await get(SNOOZE_KEY),
        lastChangeAt: changes.length ? Math.max(...changes) : undefined,
        liveTrips: await db.trips.filter((r) => isLive(r)).count(),
      };
    },
  );
  const remind = $derived(
    notices.current !== undefined &&
      !notices.current.welcome &&
      shouldRemind({ now: Date.now(), ...notices.current }),
  );
  async function dismissWelcome() {
    await db.settings.put({ key: WELCOME_KEY, value: Date.now() });
    // the card's button is gone: continue on the map
    focusMap();
  }
  const snooze = () => db.settings.put({ key: SNOOZE_KEY, value: Date.now() + SNOOZE });

  function pick(p: Place) {
    navigate(mapHash(p.parent, p.id));
  }

  function onkeydown(e: KeyboardEvent) {
    const el = e.target as HTMLElement;
    const typing = el.closest(
      'input:not([type=radio], [type=checkbox]), textarea, select, [contenteditable]',
    );
    if (e.key === '/' && !typing && !document.querySelector('dialog[open]')) {
      e.preventDefault();
      searchBox?.focus();
    } else if (e.key === 'Escape' && !typing && !document.querySelector('dialog[open]')) {
      // close the panel first, then go up a level (AC-M2)
      // read the URL, not props: the hashchange that updates them may still be queued
      const r = parseHash(location.hash);
      if (r.name === 'map' && r.region) close();
      else up();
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
  {:else if !loaded}
    <p class="state" role="status">{t('map.loading')}</p>
  {:else}
    <div class={['stage', { sheet: selected }]}>
      {#if notices.current?.welcome}<Welcome onclose={dismissWelcome} />{/if}
      <MapView
        bind:this={view}
        level={loaded.level}
        entry={loaded.entry}
        label={entry && countryProps
          ? t('map.country', { name: name(countryProps) })
          : t('map.world')}
        statusOf={shownOf}
        selected={region}
        onselect={select}
        onstatus={setStatus}
        ondrill={drill}
        onup={up}
        autofocus={notices.current?.welcome === false}
        maskOf={(id) => masks.get(id)}
        display={masks.size ? prefs.mapDisplay : 'both'}
      />
      {#if masks.size}
        <div class="display" role="group" aria-label={t('map.display')} title={t('map.display')}>
          {#each DISPLAYS as d (d)}
            <button
              class="btn"
              aria-pressed={prefs.mapDisplay === d}
              onclick={() => setMapDisplay(d)}
            >
              {t(`map.display.${d}`)}
            </button>
          {/each}
        </div>
      {/if}
      {#if filterYears.length}
        <FilterBar years={filterYears} />
      {/if}
      <button
        class="btn btn-icon reset"
        onclick={() => view?.resetView()}
        aria-label={t('map.reset')}
        title={t('map.reset')}
      >
        <RotateCcw size={20} aria-hidden="true" />
      </button>
      {#if remind && !narrow.current}
        {@render reminder()}
      {:else if empty && !notices.current?.welcome}
        <!-- goes away with the first mark; the bubble's text is the hint, the mascot is decoration -->
        <p class="hint bubble"><Mascot variant="wave" size={34} />{t('map.hintBubble')}</p>
      {/if}
      <!-- the previous level stays on screen (and mounted, for the transition) while the next one loads -->
      {#if !level}<p class="hint" role="status">{t('map.loading')}</p>{/if}
      {#if !narrow.current}{@render passport()}{/if}
    </div>
    <!-- phones: strips under the map, where the panel opens, so the map's top edge never moves -->
    {#if narrow.current}
      <!-- hidden, not removed: the passport also announces a new rank while the panel is open -->
      <div class="strips" hidden={!!selected || !!notices.current?.welcome}>
        {@render passport()}
        {#if remind}{@render reminder()}{/if}
      </div>
    {/if}
    {#if selected}
      {const isCountry = $derived(!entry)}
      <RegionPanel
        place={selected}
        own={index.own(selected.id)}
        shown={statusOf(selected.id)}
        childCount={isCountry ? index.childCounts(selected.id)[statusOf(selected.id)] : 0}
        explore={isCountry && countryEntry(selected.id)
          ? countCountry(index, selected.id)
          : undefined}
        trips={tripList}
        feature={loaded.level.features.find((f) => f.properties.id === selected.id)}
        level={loaded.entry}
        photoAllowed={isBeen(index.effective(selected.id))}
        onstatus={(s) => setStatus(selected.id, s)}
        onexplore={() => drill(selected.id)}
        onclose={async () => {
          close();
          await tick();
          focusMap(); // the button is gone: continue on the map
        }}
      />
    {/if}
  {/if}
</main>

{#snippet passport()}
  <Legend
    count={progress.text}
    scale={progress.scale}
    x={progress.x}
    total={progress.total}
    ready={rows.current !== undefined}
    hint={t('map.keys')}
    compact={narrow.current || short.current || (!!selected && tight.current)}
    level={entry?.iso3 ?? null}
  />
{/snippet}
{#snippet reminder()}
  <BackupReminder never={notices.current?.lastBackupAt === undefined} onlater={snooze} />
{/snippet}

<style>
  .page {
    position: relative;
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
  .display {
    position: absolute;
    top: calc(var(--space-4) + 44px + var(--space-3));
    left: var(--space-4);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius);
    box-shadow: var(--shadow-1);
  }
  .display .btn {
    border: 0;
    border-radius: 0;
    box-shadow: none;
    transform: none;
    min-height: 36px;
  }
  .hint {
    position: absolute;
    top: var(--space-4);
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    padding: var(--space-2) var(--space-4);
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    box-shadow: var(--shadow-1);
    font-family: var(--font-head);
    font-weight: 600;
    pointer-events: none;
  }
  .hint.bubble {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: max-content;
    max-width: calc(100% - 140px); /* clear of the reset button */
    padding-left: var(--space-2);
    animation: nudge 2.4s ease-in-out 600ms 2;
  }
  @keyframes nudge {
    0%,
    100% {
      translate: 0 0;
    }
    50% {
      translate: 0 -4px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hint.bubble {
      animation: none;
    }
  }
  /* phone on its side: no room beside the panel; the reminder waits for a taller window */
  @media (min-width: 701px) and (max-height: 500px) {
    .stage > :global(.reminder),
    .stage.sheet > :global(.legend) {
      display: none;
    }
  }
  /* phones: the map on top, the panel or the strips under it */
  @media (max-width: 700px) {
    .page {
      flex-direction: column;
      overflow-y: auto; /* 400% zoom: a very short window scrolls instead of losing the map */
    }
    .stage {
      min-height: 160px;
      --map-zoom-bottom: var(--space-3);
    }
    .strips {
      flex: none;
    }
    .stage.sheet > :global(:is(.filters, .display)) {
      display: none;
    }
    .reset {
      top: var(--space-3);
      left: var(--space-3);
    }
    .crumbs [aria-current] {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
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
