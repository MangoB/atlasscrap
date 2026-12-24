<script lang="ts">
  import type { Trip } from '../../lib/db/schema';
  import { displayYear, parsePartial } from '../../lib/dates';
  import { i18n, placeName, t } from '../../lib/i18n/index.svelte';
  import { groupByYear } from '../../lib/stats/filter';
  import { defaultTitle } from '../../lib/trips';
  import Avatar from '../companions/Avatar.svelte';
  import Mascot from '../components/Mascot.svelte';
  import { photoSrc } from '../photos/photoSrc';
  import { prefs } from '../prefs.svelte';
  import type { Place } from '../map/search-index';

  let {
    trips,
    all,
    places,
    covers,
  }: {
    trips: Trip[]; // shown (filtered)
    all: Trip[]; // every trip, to tell which places are new
    places: Map<string, Place>;
    covers: Map<string, string>;
  } = $props();

  const groups = $derived(groupByYear(trips, all));
  const year = (y: number) => displayYear(y, i18n.locale, prefs.era);
  const nameOf = (id: string) => {
    const p = places.get(id);
    return p ? placeName(p) : id;
  };
  const MAX_CHIPS = 4;

  // "12 ก.พ. 2024", "ก.พ. 2024" or "2024", in the user's era
  const fmt = $derived.by(() => {
    const cal = i18n.locale === 'th' && prefs.era === 'be' ? 'buddhist' : 'gregory';
    const loc = `${i18n.locale === 'th' ? 'th-TH' : 'en-GB'}-u-ca-${cal}`;
    return (value: string) => {
      const d = parsePartial(value);
      if (!d) return value;
      const date = new Date(Date.UTC(d.year, (d.month ?? 1) - 1, d.day ?? 1));
      return new Intl.DateTimeFormat(loc, {
        timeZone: 'UTC',
        year: 'numeric',
        ...(d.month ? { month: 'short' } : {}),
        ...(d.day ? { day: 'numeric' } : {}),
      }).format(date);
    };
  });
  const when = (tr: Trip) =>
    tr.endDate && tr.endDate !== tr.startDate
      ? `${fmt(tr.startDate)} – ${fmt(tr.endDate)}`
      : fmt(tr.startDate);
  const title = (tr: Trip) => tr.title || defaultTitle(tr.regionIds.map(nameOf), year(tr.year));
  const coverOf = (tr: Trip) => tr.coverPhotoId ?? covers.get(tr.id);
</script>

{#if groups.length}
  <ol class="years">
    {#each groups as g (g.year)}
      <li class="year">
        <h2>
          <span class="badge">{year(g.year)}</span>
          <span class="sum">{t('stats.yearHead', { n: g.trips.length, p: g.newPlaces })}</span>
        </h2>
        <ol class="trips">
          {#each g.trips as tr (tr.id)}
            {const cover = $derived(coverOf(tr))}
            <li>
              <a class="trip sticker" href="#/trip/{tr.id}">
                <span class="cover">
                  {#if cover}
                    <img {@attach photoSrc(cover, 'thumb')} alt="" draggable="false" />
                  {:else}
                    <Mascot variant="idle" size={40} />
                  {/if}
                </span>
                <span class="body">
                  <span class="name">{title(tr)}</span>
                  <span class="when">{when(tr)}</span>
                  <span class="chips">
                    {#each tr.regionIds.slice(0, MAX_CHIPS) as id (id)}
                      <span class="chip">{nameOf(id)}</span>
                    {/each}
                    {#if tr.regionIds.length > MAX_CHIPS}
                      <span class="chip more">+{tr.regionIds.length - MAX_CHIPS}</span>
                    {/if}
                  </span>
                  {#if tr.companions.length}
                    <span class="with">
                      <span class="faces">
                        {#each tr.companions.slice(0, MAX_CHIPS) as name (name)}
                          <Avatar {name} size={24} />
                        {/each}
                      </span>
                      {tr.companions.join(', ')}
                    </span>
                  {/if}
                </span>
              </a>
            </li>
          {/each}
        </ol>
      </li>
    {/each}
  </ol>
{:else}
  <div class="none sticker">
    <Mascot variant="sleepy" size={48} />
    <p>{t('stats.noTrips')}</p>
    <a class="btn" href="#/trip/new">{t('stats.addTrip')}</a>
  </div>
{/if}

<style>
  .years,
  .trips {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .year {
    position: relative;
    padding-left: var(--space-5);
    padding-bottom: var(--space-5);
    border-left: 3px dashed var(--ink);
    margin-left: var(--space-3);
  }
  .year:last-child {
    border-left-color: transparent;
  }
  h2 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin: 0 0 var(--space-3) calc(-1 * var(--space-5) - 20px);
    font-size: 1.25rem;
  }
  .badge {
    padding: var(--space-1) var(--space-3);
    background: var(--map-visited);
    color: var(--on-primary);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    box-shadow: var(--shadow-1);
  }
  .sum {
    font-family: var(--font-body, inherit);
    font-size: 1rem;
    font-weight: 600;
    color: var(--muted);
  }
  .trips {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
    gap: var(--space-3);
  }
  .trip {
    display: flex;
    gap: var(--space-3);
    padding: var(--space-3);
    color: var(--ink);
    text-decoration: none;
    height: 100%;
  }
  .trip:hover {
    background: var(--soft);
  }
  .cover {
    display: grid;
    place-items: center;
    flex: none;
    width: 88px;
    height: 88px;
    overflow: hidden;
    background: var(--track);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius);
  }
  .cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .body {
    display: grid;
    overflow-wrap: anywhere;
    align-content: start;
    gap: var(--space-1);
    min-width: 0;
  }
  .name {
    font-family: var(--font-head);
    font-weight: 700;
    font-size: 1.0625rem;
  }
  .when,
  .with {
    color: var(--muted);
    font-size: 0.875rem;
  }
  .faces {
    display: inline-flex;
    margin-right: var(--space-1);
    vertical-align: middle;
  }
  .faces :global(.avatar + .avatar) {
    margin-left: -6px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
  .chip {
    padding: 0 var(--space-2);
    background: var(--chip-visited);
    border: 1px solid var(--ink);
    border-radius: var(--radius-pill);
    font-size: 0.8125rem;
  }
  .chip.more {
    background: var(--surface);
  }
  .none {
    display: grid;
    justify-items: center;
    gap: var(--space-3);
    max-width: 420px;
    margin: var(--space-5) auto;
    padding: var(--space-5);
    text-align: center;
  }
  .none p {
    margin: 0;
  }
  /* wide: the year beside its trips instead of above them, so more years fit */
  @media (min-width: 900px) {
    .year {
      display: grid;
      grid-template-columns: 150px 1fr;
      align-items: start;
      gap: var(--space-3);
    }
    h2 {
      display: grid;
      justify-items: start;
      gap: var(--space-2);
      margin-bottom: 0;
    }
    .sum {
      padding-left: var(--space-6); /* clear of the line */
      font-size: 0.875rem;
    }
  }
  @media (max-width: 700px) {
    .trips {
      grid-template-columns: 1fr;
    }
  }
</style>
