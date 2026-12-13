<script lang="ts">
  import TopBar from '../components/TopBar.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import BackupSection from './BackupSection.svelte';
</script>

<TopBar />
<main class="settings">
  <h1>{t('nav.settings')}</h1>
  <BackupSection />
</main>

<style>
  .settings {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: grid;
    align-content: start;
    gap: var(--space-4);
    padding: var(--space-4);
  }
  h1 {
    margin: 0;
  }
</style>
