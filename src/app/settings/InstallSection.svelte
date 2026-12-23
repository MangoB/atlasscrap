<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';
  import { install, isInstalled, isIos, pwa } from '../pwa.svelte';

  const installed = isInstalled();
  const ios = isIos();
</script>

{#if installed || ios || pwa.installPrompt || pwa.offlineReady}
  <section class="card sticker" aria-labelledby="install-title">
    <h2 id="install-title">{t(installed ? 'install.offlineTitle' : 'install.title')}</h2>
    {#if pwa.offlineReady}<p>{t('install.ready')}</p>{/if}
    {#if !installed}
      {#if pwa.installPrompt}
        <p class="hint">{t('install.hint')}</p>
        <div>
          <button type="button" class="btn" onclick={install}>{t('install.button')}</button>
        </div>
      {:else if ios}
        <p>{t('install.iosIntro')}</p>
        <ol>
          <li>{t('install.ios1')}</li>
          <li>{t('install.ios2')}</li>
          <li>{t('install.ios3')}</li>
        </ol>
        <p class="hint">{t('install.iosWarn')}</p>
      {:else}
        <p class="hint">{t('install.menu')}</p>
      {/if}
    {/if}
  </section>
{/if}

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
  ol {
    margin: 0;
    padding-left: 1.4em;
    display: grid;
    gap: var(--space-1);
  }
  .hint {
    color: var(--muted);
    font-size: 14px;
  }
</style>
