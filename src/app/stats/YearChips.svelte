<script lang="ts">
  import { displayYear } from '../../lib/dates';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { filter, setWith, setYears } from '../filter.svelte';
  import { prefs } from '../prefs.svelte';

  let { years }: { years: number[] } = $props();
  const is = (y: number | null) =>
    y === null ? filter.years === null : filter.years?.[0] === y && filter.years[1] === y;
  const withText = $derived(
    filter.with === null
      ? ''
      : filter.with === ''
        ? t('filter.solo')
        : t('filter.with', { name: filter.with }),
  );
</script>

{#if years.length || withText}
  <div class="chips" role="group" aria-label={t('filter.label')}>
    <button class="chip" aria-pressed={is(null)} onclick={() => setYears(null)}>
      {t('filter.allYears')}
    </button>
    {#each years as y (y)}
      <button class="chip" aria-pressed={is(y)} onclick={() => setYears([y, y])}>
        {displayYear(y, i18n.locale, prefs.era)}
      </button>
    {/each}
    {#if withText}
      <button
        class="chip with"
        onclick={() => setWith(null)}
        aria-label={t('filter.clear', { what: withText })}
      >
        {withText} ✕
      </button>
    {/if}
  </div>
{/if}

<style>
  .chips {
    display: flex;
    gap: var(--space-2);
    overflow-x: auto;
    padding: 2px 4px var(--space-2) 2px;
    margin-bottom: var(--space-3);
  }
  .chip {
    flex: none;
    min-height: 40px;
    padding: 0 var(--space-4);
    background: var(--surface);
    color: var(--ink);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    font-family: var(--font-head);
    font-weight: 600;
    cursor: pointer;
  }
  .chip[aria-pressed='true'] {
    background: var(--ink);
    color: var(--surface);
  }
  .with {
    background: var(--chip-visited);
  }
</style>
