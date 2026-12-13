<script lang="ts">
  import { i18n, setLocale, t } from '../../lib/i18n/index.svelte';

  let { onclose }: { onclose: () => void } = $props();
  let heading: HTMLElement;
  // it appears once the settings are read: never pull focus from something the user already reached
  $effect(() => {
    // (the map focuses itself on load; that is not the user's choice)
    const a = document.activeElement;
    if (!a || a === document.body || a.closest('svg')) heading.focus();
  });
</script>

<section class="welcome" aria-labelledby="welcome-title">
  <h2 id="welcome-title" tabindex="-1" bind:this={heading}>{t('welcome.title')}</h2>
  <div class="lang" role="group" aria-label={t('lang.label')}>
    <button
      class="btn"
      aria-pressed={i18n.locale === 'th'}
      lang="th"
      onclick={() => setLocale('th')}
    >
      ไทย
    </button>
    <button
      class="btn"
      aria-pressed={i18n.locale === 'en'}
      lang="en"
      onclick={() => setLocale('en')}
    >
      English
    </button>
  </div>
  <ol>
    <li>{t('welcome.step1')}</li>
    <li>{t('welcome.step2')}</li>
    <li>{t('welcome.step3')}</li>
  </ol>
  <p class="local">{t('welcome.local')}</p>
  <div class="actions">
    <a class="btn" href="#/settings" onclick={onclose}>{t('welcome.restore')}</a>
    <button class="btn btn-primary" onclick={onclose}>{t('welcome.start')}</button>
  </div>
</section>

<style>
  .welcome {
    position: absolute;
    z-index: 5;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(440px, calc(100% - 2 * var(--space-4)));
    max-height: calc(100% - 2 * var(--space-4));
    overflow: auto;
    display: grid;
    gap: var(--space-3);
    padding: var(--space-5);
    background: var(--surface);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-2);
  }
  h2 {
    margin: 0;
    font-size: 22px;
  }
  .lang,
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .actions {
    justify-content: end;
  }
  ol {
    margin: 0;
    padding-left: 1.4em;
    display: grid;
    gap: var(--space-1);
  }
  p {
    margin: 0;
  }
  .local {
    color: var(--muted);
  }
</style>
