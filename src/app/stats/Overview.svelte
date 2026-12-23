<script lang="ts">
  import Star from '@lucide/svelte/icons/star';
  import MapPin from '@lucide/svelte/icons/map-pin';
  import type { Trip } from '../../lib/db/schema';
  import registry from '../../lib/geo/registry.json';
  import { i18n, placeName, t } from '../../lib/i18n/index.svelte';
  import { rankCompanions } from '../../lib/stats/filter';
  import { rankOf, type RankScale } from '../../lib/stats/rank';
  import { countCountry, countWorld, type StatusIndex } from '../../lib/stats/status';
  import { setWith } from '../filter.svelte';
  import { mapHash, navigate } from '../router.svelte';
  import type { Place } from '../map/search-index';
  import Avatar from '../companions/Avatar.svelte';
  import { editing } from '../companions/companions.svelte';
  import Mascot from '../components/Mascot.svelte';

  let {
    index,
    want,
    trips,
    places,
  }: {
    index: StatusIndex; // what the filter shows
    want: number; // places marked "want to go" (unfiltered: it has no year)
    trips: Trip[];
    places: Map<string, Place>;
  } = $props();

  interface Tile {
    key: string;
    label: string;
    x: number;
    total?: number;
    scale?: RankScale;
  }
  const tiles = $derived.by((): Tile[] => {
    const w = countWorld(index);
    return [
      { key: 'world', label: t('stats.world'), x: w.countries, total: 195, scale: 'world' },
      ...registry.countries.map((c): Tile => {
        const { been, total } = countCountry(index, c.iso3);
        const label = t('stats.country', {
          unit: c.subdivisionLabel[i18n.locale],
          country: c.name[i18n.locale],
        });
        return { key: c.iso3, label, x: been, total, scale: 'country' };
      }),
      { key: 'other', label: t('stats.other'), x: w.otherTerritories },
      { key: 'want', label: t('stats.want'), x: want },
    ];
  });
  const rankName = (tile: Tile) =>
    t(
      `rank.${tile.scale}.${rankOf(tile.scale!, tile.x, tile.total!).level}` as Parameters<
        typeof t
      >[0],
    );
  const pct = (tile: Tile) => (tile.total ? Math.round((tile.x / tile.total) * 100) : 0);

  const buddies = $derived(rankCompanions(trips));
  const top = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built fresh on each derive
    const n = new Map<string, number>();
    for (const tr of trips) for (const id of tr.regionIds) n.set(id, (n.get(id) ?? 0) + 1);
    return [...n]
      .filter(([, c]) => c > 1)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5);
  });
  const nameOf = (id: string) => {
    const p = places.get(id);
    return p ? placeName(p) : id;
  };
  const hrefOf = (id: string) => mapHash(places.get(id)?.parent ?? null, id);

  function showWith(name: string) {
    setWith(name);
    navigate('#/map');
  }
</script>

<ul class="tiles">
  {#each tiles as tile (tile.key)}
    <li class="tile sticker {tile.scale ?? tile.key}" data-tile={tile.key}>
      <span class="label">{tile.label}</span>
      <span class="num">
        {tile.x}{#if tile.total}<small>/{tile.total}</small>{/if}
      </span>
      {#if tile.scale}
        <span
          class="bar"
          role="progressbar"
          aria-label={tile.label}
          aria-valuemin="0"
          aria-valuemax={tile.total}
          aria-valuenow={tile.x}
        >
          <span class="fill" style:width="{pct(tile)}%"></span>
        </span>
        <span class="rank"><Star size={14} aria-hidden="true" />{rankName(tile)}</span>
      {/if}
    </li>
  {/each}
</ul>

<div class="cards">
  <section class="card sticker" aria-labelledby="buddies">
    <h2 id="buddies">{t('stats.companions')}</h2>
    {#if buddies.people.length}
      <ol class="list">
        {#each buddies.people.slice(0, 5) as p (p.name)}
          <li>
            <button
              class="face"
              onclick={() => (editing.name = p.name)}
              aria-label={t('companion.edit', { name: p.name })}
              title={t('companion.edit', { name: p.name })}
            >
              <Avatar name={p.name} size={40} />
            </button>
            <span class="who">{p.name}</span>
            <span class="count">{t('stats.trips', { n: p.trips })}</span>
            <button
              class="btn btn-icon small"
              onclick={() => showWith(p.name)}
              aria-label={t('stats.showOnMap', { name: p.name })}
              title={t('stats.showOnMap', { name: p.name })}
            >
              <MapPin size={18} aria-hidden="true" />
            </button>
          </li>
        {/each}
      </ol>
      {#if buddies.solo}<p class="muted">{t('stats.solo', { n: buddies.solo })}</p>{/if}
    {:else}
      <div class="none">
        <Mascot variant="idle" size={40} />
        <p>{t('stats.noCompanions')}</p>
      </div>
    {/if}
  </section>

  <section class="card sticker" aria-labelledby="top">
    <h2 id="top">{t('stats.topPlaces')}</h2>
    {#if top.length}
      <ol class="list">
        {#each top as [id, n] (id)}
          <li>
            <a class="who" href={hrefOf(id)}>{nameOf(id)}</a>
            <span class="count">{t('stats.times', { n })}</span>
          </li>
        {/each}
      </ol>
    {:else}
      <div class="none">
        <Mascot variant="sleepy" size={40} />
        <p>{t('stats.noTopPlaces')}</p>
      </div>
    {/if}
  </section>
</div>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-3);
    margin: 0 0 var(--space-5);
    padding: 0;
    list-style: none;
  }
  .tile {
    display: grid;
    align-content: start;
    gap: var(--space-2);
    padding: var(--space-4);
  }
  .label {
    color: var(--muted);
    font-weight: 600;
  }
  .num {
    font-family: var(--font-head);
    font-size: 2.5rem;
    font-weight: 700;
    line-height: 1.1;
  }
  .num small {
    font-size: 1.25rem;
    color: var(--muted);
  }
  .bar {
    display: block;
    height: 12px;
    background: var(--track);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: repeating-linear-gradient(-45deg, var(--map-visited) 0 6px, #ec5f82 6px 12px);
  }
  .country .fill {
    background: var(--map-lived);
  }
  .rank {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    justify-self: start;
    padding: 2px var(--space-2);
    background: var(--chip-lived);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    font-size: 0.8125rem;
    font-weight: 600;
  }
  .want {
    background: var(--chip-want);
  }
  .cards {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4);
  }
  .card {
    padding: var(--space-4) var(--space-5);
  }
  h2 {
    margin: 0 0 var(--space-3);
    font-size: 1.25rem;
  }
  .list {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .list li {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 44px;
  }
  .who {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: 600;
    color: var(--ink);
  }
  .count {
    color: var(--muted);
  }
  .face {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    cursor: pointer;
  }
  .btn.small {
    width: 36px;
    height: 36px;
    min-height: 36px;
  }
  .muted {
    color: var(--muted);
    margin: var(--space-3) 0 0;
  }
  .none {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    color: var(--muted);
  }
  .none p {
    margin: 0;
  }
  @media (min-width: 1100px) {
    .tiles {
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    }
  }
  @media (max-width: 700px) {
    .tiles {
      grid-template-columns: 1fr 1fr;
    }
    .tile:last-child:nth-child(odd) {
      grid-column: 1 / -1;
    }
    .cards {
      grid-template-columns: 1fr;
    }
    .num {
      font-size: 2rem;
    }
  }
</style>
