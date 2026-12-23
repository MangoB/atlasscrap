<script lang="ts">
  import { tick } from 'svelte';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import {
    loadAliases,
    loadPlaces,
    searchPlaces,
    type Alias,
    type Hit,
    type Place,
  } from './search-index';

  let { onpick, describedby }: { onpick: (place: Place) => void; describedby?: string } = $props();

  let query = $state('');
  let places = $state.raw<Place[]>([]);
  let active = $state(0);
  let open = $state(false);
  let failed = $state(false);
  let input: HTMLInputElement;

  let aliases = $state.raw<Alias[]>([]);
  const results = $derived(searchPlaces(places, query, 8, aliases));
  const label = (p: Hit) => {
    const th = i18n.locale === 'th';
    const parent = p.parent && places.find((x) => x.id === p.parent && !x.parent);
    const name = th ? p.name_th : p.name_en;
    // English UI shows English names only; Thai UI adds the English name as a helper
    const sub = [
      th ? (p.via?.en ?? p.name_en) : '',
      parent ? (th ? parent.name_th : parent.name_en) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    // a city or spot leads to its province: "เฉิงตู → เสฉวน"
    return { main: p.via ? `${th ? p.via.th : p.via.en} → ${name}` : name, sub };
  };

  async function prepare() {
    if (!aliases.length)
      loadAliases().then(
        (a) => (aliases = a),
        () => {}, // search still works on region names; retried on the next focus
      );
    if (places.length) return;
    try {
      places = await loadPlaces();
      failed = false;
    } catch {
      failed = true; // retried on the next focus
    }
  }

  export function focus() {
    input.focus();
    input.select();
  }

  function pick(p: Place) {
    onpick(p);
    query = '';
    open = false;
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      open = true;
      const n = results.length;
      if (n) active = (active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
      void tick().then(() =>
        document.getElementById(`opt-${results[active]?.id}`)?.scrollIntoView({ block: 'nearest' }),
      );
    } else if (e.key === 'Enter' && open && results[active]) {
      e.preventDefault();
      pick(results[active]);
    } else if (e.key === 'Escape') {
      open = false;
    }
  }
</script>

<div class="search">
  <label class="visually-hidden" for="region-search">{t('search.label')}</label>
  <input
    bind:this={input}
    id="region-search"
    type="search"
    role="combobox"
    autocomplete="off"
    aria-autocomplete="list"
    aria-describedby={describedby}
    aria-controls="region-search-list"
    aria-expanded={open && query.trim() !== ''}
    aria-activedescendant={open && results[active] ? `opt-${results[active].id}` : undefined}
    placeholder={t('search.placeholder')}
    bind:value={query}
    onfocus={prepare}
    oninput={() => {
      open = true;
      active = 0;
    }}
    onblur={() => (open = false)}
    {onkeydown}
  />
  {#if open && query.trim()}
    <ul id="region-search-list" role="listbox" aria-label={t('search.label')}>
      {#each results as p, i (p.id)}
        {const l = $derived(label(p))}
        <!-- mousedown: pick before the input's blur closes the list -->
        <li
          id="opt-{p.id}"
          role="option"
          aria-selected={i === active}
          onmousedown={(e) => {
            e.preventDefault();
            pick(p);
          }}
        >
          <span>{l.main}</span> <span class="sub">{l.sub}</span>
        </li>
      {:else}
        <li class="none" role="presentation">{failed ? t('map.loadError') : t('search.none')}</li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .search {
    position: relative;
    width: min(100%, 420px);
  }
  input {
    width: 100%;
    height: 44px;
    padding: 0 var(--space-4);
    border: var(--border-w) solid var(--control-border);
    border-radius: var(--radius-pill);
    background: var(--surface);
  }
  ul {
    position: absolute;
    z-index: 20;
    top: calc(100% + 6px);
    left: 0;
    right: 0;
    margin: 0;
    padding: var(--space-1);
    list-style: none;
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-1);
  }
  /* phones: as wide as the screen, short enough to end above the on-screen keyboard */
  @media (max-width: 700px) {
    ul {
      position: fixed;
      top: 60px;
      left: var(--space-3);
      right: var(--space-3);
      max-height: min(45dvh, 260px);
      overflow-y: auto;
    }
  }
  li {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  li[aria-selected='true'] {
    background: var(--chip-lived);
    box-shadow: inset 4px 0 0 var(--primary);
  }
  .sub,
  .none {
    color: var(--muted);
    font-size: 14px;
  }
</style>
