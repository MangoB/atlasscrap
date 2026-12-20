<script lang="ts">
  import { i18n, setLocale, t } from '../../lib/i18n/index.svelte';
  import Mascot from '../components/Mascot.svelte';

  let { onclose }: { onclose: () => void } = $props();
  let heading: HTMLElement;
  // the map does not autofocus while this card may show, so focus is still on the page: take it
  // (never from something the user reached first)
  $effect(() => {
    if (!document.activeElement || document.activeElement === document.body) heading.focus();
  });
</script>

<section class="welcome" aria-labelledby="welcome-title">
  <div class="hello">
    <Mascot variant="wave" size={44} />
    <h2 id="welcome-title" tabindex="-1" bind:this={heading}>{t('welcome.title')}</h2>
  </div>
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
    top: 46%; /* a little high: the Bangkok inset sits low on the right */
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(440px, calc(100% - 2 * var(--space-4)));
    max-height: calc(100% - 2 * var(--space-4));
    overflow: auto;
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4) var(--space-5);
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-2);
  }
  .hello {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  h2 {
    margin: 0;
    font-size: 23px;
  }
  .lang .btn {
    min-height: 36px;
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
    padding: 0;
    display: grid;
    gap: var(--space-1);
    list-style: none;
    counter-reset: step;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    counter-increment: step;
  }
  li::before {
    content: counter(step);
    flex: none;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border: var(--border-w) solid var(--ink);
    border-radius: 50%;
    font-family: var(--font-head);
    font-weight: 700;
    font-size: 19px; /* large text: white on coral is 4.23:1 */
    line-height: 1;
    padding-bottom: 3px; /* Mali digits sit low */
    color: var(--on-primary);
    background: var(--map-visited);
  }
  li:nth-child(2)::before {
    background: var(--map-lived);
  }
  li:nth-child(3)::before {
    color: var(--ink);
    background: var(--map-want);
  }
  p {
    margin: 0;
  }
  .local {
    color: var(--muted);
  }
</style>
