<script lang="ts">
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { loadPlaces, searchPlaces, type Place } from './search-index';

  let { onpick, describedby }: { onpick: (place: Place) => void; describedby?: string } = $props();

  let query = $state('');
  let places = $state.raw<Place[]>([]);
  let active = $state(0);
  let open = $state(false);
  let failed = $state(false);
  let input: HTMLInputElement;

  const results = $derived(searchPlaces(places, query));
  const label = (p: Place) => {
    const [main, other] = i18n.locale === 'th' ? [p.name_th, p.name_en] : [p.name_en, p.name_th];
    const parent = p.parent && places.find((x) => x.id === p.parent && !x.parent);
    const where = parent ? ` · ${i18n.locale === 'th' ? parent.name_th : parent.name_en}` : '';
    return { main, sub: `${other}${where}` };
  };

  async function prepare() {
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
        {@const l = label(p)}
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
    height: 36px;
    padding: 0 var(--space-3);
    border: 1px solid var(--control-border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  ul {
    position: absolute;
    z-index: 20;
    top: calc(100% + 4px);
    left: 0;
    right: 0;
    margin: 0;
    padding: var(--space-1) 0;
    list-style: none;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--radius);
    box-shadow: var(--shadow-2);
  }
  li {
    padding: var(--space-1) var(--space-3);
    cursor: pointer;
  }
  li[aria-selected='true'] {
    background: var(--canvas);
  }
  .sub,
  .none {
    color: var(--muted);
    font-size: 14px;
  }
</style>
