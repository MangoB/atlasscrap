<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { displayYear } from '../../lib/dates';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { filter, setWith, setYears } from '../filter.svelte';
  import { prefs } from '../prefs.svelte';

  /** Years to pick from, newest first. */
  let { years }: { years: number[] } = $props();

  const show = (y: number) => displayYear(y, i18n.locale, prefs.era);
  const single = $derived(
    filter.years && filter.years[0] === filter.years[1] ? filter.years[0] : null,
  );
  const rangeText = $derived(
    filter.years && single === null
      ? t('filter.range', { from: show(filter.years[0]), to: show(filter.years[1]) })
      : '',
  );
  const withText = $derived(
    filter.with === null
      ? ''
      : filter.with === ''
        ? t('filter.solo')
        : t('filter.with', { name: filter.with }),
  );

  function onchange(e: Event) {
    const v = (e.currentTarget as HTMLSelectElement).value;
    setYears(v ? [Number(v), Number(v)] : null);
  }
</script>

<div class="filters">
  <select aria-label={t('filter.label')} title={t('filter.label')} value={single ?? ''} {onchange}>
    <option value="">{rangeText || t('filter.allYears')}</option>
    {#each years as y (y)}<option value={y}>{show(y)}</option>{/each}
  </select>
  {#if withText}
    <button
      class="chip"
      onclick={() => setWith(null)}
      aria-label={t('filter.clear', { what: withText })}
    >
      {withText}
      <X size={16} aria-hidden="true" />
    </button>
  {/if}
</div>

<style>
  .filters {
    position: absolute;
    /* top right: clear of the reset button and display toggle (left) and the centred hint/reminder */
    top: var(--space-4);
    right: var(--space-4);
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: var(--space-2);
  }
  select {
    min-height: 44px;
    border-radius: var(--radius-pill);
    font-family: var(--font-head);
    font-weight: 600;
    box-shadow: var(--shadow-1);
  }
  .chip {
    max-width: 180px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-height: 36px;
    padding: 0 var(--space-3);
    background: var(--chip-visited);
    color: var(--ink);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
</style>
