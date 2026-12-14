<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';

  let { count, hint }: { count: string; hint?: string } = $props();
  const STATUSES = ['visited', 'lived', 'want', 'none'] as const;
</script>

<section class="legend" aria-label={t('legend.title')}>
  <p class="count" aria-live="polite">{count}</p>
  <ul>
    {#each STATUSES as s (s)}
      <li class={s}><span class="swatch" aria-hidden="true"></span>{t(`status.${s}`)}</li>
    {/each}
  </ul>
  {#if hint}<p class="keys">{hint}</p>{/if}
</section>

<style>
  .legend {
    position: absolute;
    left: var(--space-4);
    bottom: var(--space-4);
    padding: var(--space-3) var(--space-4);
    background: var(--surface);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-1);
  }
  .keys {
    margin: var(--space-2) 0 0;
    font-size: 12px;
    color: var(--muted);
  }
  @media (max-width: 700px) {
    .keys {
      display: none; /* keyboard shortcuts are a desktop aid */
    }
  }
  .count {
    margin: 0 0 var(--space-2);
    font-weight: 600;
  }
  ul {
    display: flex;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 14px;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .swatch {
    width: 14px;
    height: 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--map-country-border);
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
</style>
