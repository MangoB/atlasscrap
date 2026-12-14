<script lang="ts">
  import { i18n, setLocale, t } from '../lib/i18n/index.svelte';
</script>

<main>
  <h1>AtlasScrap</h1>
  <p>{t('app.tagline')}</p>
  <p class="muted">{t('app.comingSoon')}</p>
  <button onclick={() => setLocale(i18n.locale === 'th' ? 'en' : 'th')}>{t('lang.switch')}</button>
</main>

<style>
  main {
    max-width: 40rem;
    margin: 4rem auto;
    padding: 0 1rem;
  }
  .muted {
    color: #6b7280;
  }
</style>
