<script lang="ts">
  import MapPage from './map/MapPage.svelte';
  import TripPage from './trip/TripPage.svelte';
  import { t } from '../lib/i18n/index.svelte';
  import TopBar from './components/TopBar.svelte';
  import { db } from '../lib/db/schema';
  import { showToast } from './components/toast.svelte';

  // another tab cleared the data (or a newer version upgraded it): Dexie closes this connection
  db.on('versionchange', () => {
    // and stays closed: a stale tab must not reopen (and so recreate) a database cleared elsewhere
    db.close({ disableAutoOpen: true });
    showToast(
      t('common.dataChanged'),
      { label: t('common.reload'), run: () => location.reload() },
      24 * 3_600_000,
      'versionchange',
    );
    return false; // or Dexie's own handler closes it again with auto-open on
  });
  // settings carries the zip library: loaded only when opened
  const settingsPage = () => import('./settings/SettingsPage.svelte');
  const albumPage = () => import('./trip/Album.svelte');
  const statsPage = () => import('./stats/StatsPage.svelte');
  import Toasts from './components/Toasts.svelte';
  import { router } from './router.svelte';
  import { watchBadges } from './badges.svelte';
  import { share } from './share/share.svelte';
  // the share editor carries the canvas renderer: loaded only when opened
  const shareDialog = () =>
    import('./share/ShareDialog.svelte').catch((e) => {
      // offline, or a new version replaced the file: say so instead of doing nothing
      setTimeout(() => (share.open = false));
      showToast(t('common.loadFailed'));
      throw e;
    });

  import { editing } from './companions/companions.svelte';
  const companionDialog = () =>
    import('./companions/CompanionDialog.svelte').catch((e) => {
      setTimeout(() => (editing.name = null));
      showToast(t('common.loadFailed'));
      throw e;
    });

  watchBadges();
</script>

<div class="app">
  {#if router.route.name === 'map'}
    <MapPage country={router.route.country} region={router.route.region} />
  {:else if router.route.name === 'trip'}
    <!-- keyed: a different trip is a fresh page (no state carried over) -->
    {#key router.route.id ?? `new:${router.visit}`}
      <TripPage id={router.route.id} regions={router.route.regions} />
    {/key}
  {:else if router.route.name === 'album'}
    {#key router.route.id}
      {#await albumPage() then { default: Album }}
        <Album id={router.route.id} />
      {:catch}
        <TopBar />
        <p class="load-failed" role="alert">{t('common.loadFailed')}</p>
      {/await}
    {/key}
  {:else if router.route.name === 'stats'}
    {#await statsPage() then { default: StatsPage }}
      <StatsPage tab={router.route.tab} />
    {:catch}
      <TopBar />
      <p class="load-failed" role="alert">{t('common.loadFailed')}</p>
    {/await}
  {:else}
    {#await settingsPage() then { default: SettingsPage }}
      <SettingsPage />
    {:catch}
      <TopBar />
      <p class="load-failed" role="alert">{t('common.loadFailed')}</p>
    {/await}
  {/if}
  {#if share.open}
    {#await shareDialog() then { default: ShareDialog }}
      <ShareDialog />
    {/await}
  {/if}
  {#if editing.name !== null}
    {#await companionDialog() then { default: CompanionDialog }}
      <CompanionDialog name={editing.name} onclose={() => (editing.name = null)} />
    {/await}
  {/if}
  <Toasts />
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100dvh;
  }
  .load-failed {
    padding: var(--space-4);
  }
</style>
