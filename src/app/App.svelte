<script lang="ts">
  import TopBar from './components/TopBar.svelte';
  import MapPage from './map/MapPage.svelte';
  import { router } from './router.svelte';
  import { t } from '../lib/i18n/index.svelte';
</script>

<div class="app">
  {#if router.route.name === 'map'}
    <MapPage country={router.route.country} region={router.route.region} />
  {:else}
    <TopBar />
    <main>
      {#if router.route.name === 'settings'}
        <h1>{t('nav.settings')}</h1>
      {:else}
        <h1>{t('trip.title')}</h1>
      {/if}
    </main>
  {/if}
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
</style>
