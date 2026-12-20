<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '../../lib/i18n/index.svelte';

  // AC-B6: usage / quota, persisted or not (and why it matters), a warning from 80%
  let usage = $state<number>();
  let quota = $state<number>();
  let persisted = $state<boolean>();
  const supported = typeof navigator !== 'undefined' && !!navigator.storage?.estimate;

  async function refresh() {
    const est = await navigator.storage.estimate().catch(() => undefined);
    usage = est?.usage;
    quota = est?.quota;
    persisted = await navigator.storage.persisted?.().catch(() => undefined);
  }
  async function ask() {
    await navigator.storage.persist?.().catch(() => false);
    await refresh();
  }
  onMount(() => void (supported && refresh()));

  const fmt = (n: number) => {
    const mb = n / 1024 / 1024;
    return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
  };
  const ratio = $derived(usage !== undefined && quota ? usage / quota : undefined);
</script>

<section class="card sticker" aria-labelledby="storage-title">
  <h2 id="storage-title">{t('storage.title')}</h2>
  {#if !supported}
    <p class="hint">{t('storage.unknown')}</p>
  {:else if usage !== undefined && quota !== undefined}
    <p>{t('storage.used', { used: fmt(usage), quota: fmt(quota) })}</p>
    <meter
      min="0"
      max="1"
      low="0.6"
      high="0.8"
      optimum="0"
      value={ratio}
      aria-label={t('storage.title')}
    ></meter>
    {#if ratio !== undefined && ratio >= 0.8}
      <p class="warn" role="alert">{t('storage.almostFull')}</p>
    {/if}
  {/if}
  {#if persisted === true}
    <p>{t('storage.persisted')}</p>
  {:else if persisted === false}
    <p class="warn">{t('storage.notPersisted')}</p>
    <div><button type="button" class="btn" onclick={ask}>{t('storage.ask')}</button></div>
  {/if}
</section>

<style>
  .card {
    padding: var(--space-4) var(--space-5);
    display: grid;
    gap: var(--space-2);
    max-width: 720px;
  }
  h2 {
    margin: 0;
    font-size: 20px;
  }
  p {
    margin: 0;
  }
  .hint {
    color: var(--muted);
  }
  .warn {
    color: var(--danger);
  }
  meter {
    width: 100%;
    height: 12px;
  }
</style>
