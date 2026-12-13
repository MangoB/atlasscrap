<script lang="ts">
  import TopBar from './components/TopBar.svelte';
  import MapPage from './map/MapPage.svelte';
  import TripPage from './trip/TripPage.svelte';
  import Toasts from './components/Toasts.svelte';
  import { router } from './router.svelte';
  import { t } from '../lib/i18n/index.svelte';
</script>

<div class="app">
  {#if router.route.name === 'map'}
    <MapPage country={router.route.country} region={router.route.region} />
  {:else if router.route.name === 'trip'}
    <!-- keyed: a different trip is a fresh page (no state carried over) -->
    {#key router.route.id ?? `new:${router.route.regions.join(',')}`}
      <TripPage id={router.route.id} regions={router.route.regions} />
    {/key}
  {:else}
    <TopBar />
    <main>
      <h1>{t('nav.settings')}</h1>
    </main>
  {/if}
  <Toasts />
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
