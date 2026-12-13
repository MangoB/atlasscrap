<script lang="ts">
  import TopBar from './components/TopBar.svelte';
  import { router } from './router.svelte';
  import { t } from '../lib/i18n/index.svelte';
</script>

<div class="app">
  <TopBar />
  <main>
    {#if router.route.name === 'settings'}
      <h1>{t('nav.settings')}</h1>
    {:else if router.route.name === 'trip'}
      <h1>{t('trip.title')}</h1>
    {:else}
      <p class="muted">{t('app.tagline')}</p>
    {/if}
  </main>
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100dvh;
  }
  main {
    flex: 1;
    min-height: 0;
    padding: var(--space-4);
  }
  .muted {
    color: var(--muted);
  }
</style>
