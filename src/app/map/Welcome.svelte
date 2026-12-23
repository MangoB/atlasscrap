<script lang="ts">
  import { i18n, setLocale, t } from '../../lib/i18n/index.svelte';
  import Footprints from '@lucide/svelte/icons/footprints';
  import Heart from '@lucide/svelte/icons/heart';
  import House from '@lucide/svelte/icons/house';
  import Mascot from '../components/Mascot.svelte';
  import Stamp from './Stamp.svelte';

  const SAMPLES = [
    ['visited', Footprints],
    ['lived', House],
    ['want', Heart],
  ] as const;
  type Sample = (typeof SAMPLES)[number][0];
  // a try-out stamp: press a sample and it gets stamped, like on the map
  let playing: { n: number; x: number; y: number; status: Sample } | null = $state(null);
  let tries = 0;
  function play(status: Sample, e: MouseEvent) {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const box = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
    playing = {
      n: ++tries,
      x: b.left + b.width / 2 - box.left,
      y: b.top + b.height / 2 - box.top,
      status,
    };
  }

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
    <li>
      <div>
        {t('welcome.step2')}
        <div class="samples" role="group" aria-label={t('welcome.samples')}>
          {#each SAMPLES as [status, Icon] (status)}
            <button class="sample {status}" onclick={(e) => play(status, e)}>
              <Icon size={18} aria-hidden="true" />{t(`status.${status}`)}
            </button>
          {/each}
          {#if playing}
            {#key playing.n}
              <Stamp
                x={playing.x}
                y={playing.y}
                status={playing.status}
                confetti={false}
                ondone={() => (playing = null)}
              />
            {/key}
          {/if}
        </div>
      </div>
    </li>
    <li>{t('welcome.step3')}</li>
  </ol>
  <p class="local">
    {t('welcome.local')}
    <a href="/privacy" target="_blank">{t('settings.privacyLink')}</a>
  </p>
  <div class="actions">
    <a class="btn" href="#/settings" onclick={onclose}>{t('welcome.restore')}</a>
    <button class="btn btn-primary" onclick={onclose}>{t('welcome.start')}</button>
  </div>
</section>

<style>
  .welcome {
    position: absolute;
    z-index: 5;
    top: var(--space-5); /* near the top: the Bangkok inset and the passport card sit low */
    left: 50%;
    transform: translateX(-50%);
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
  .samples {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: var(--space-1);
  }
  .sample {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 34px;
    padding: 0 10px;
    border: 2px dashed var(--stamp);
    border-radius: var(--radius-pill);
    background: var(--surface);
    color: var(--ink); /* text stays ink for contrast; the colour is in the border and icon */
    font: inherit;
    font-size: 15px;
    font-family: var(--font-head);
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    rotate: -4deg;
    transition: rotate 120ms ease;
  }
  .sample :global(svg) {
    flex: none;
    color: var(--stamp);
  }
  .sample:nth-child(2) {
    rotate: 3deg;
  }
  .sample:hover {
    rotate: 0deg;
    border-style: solid;
  }
  .sample.visited {
    --stamp: var(--map-visited);
  }
  .sample.lived {
    --stamp: var(--map-lived);
  }
  .sample.want {
    --stamp: var(--map-want-stripe);
  }
  @media (prefers-reduced-motion: reduce) {
    .sample {
      transition: none;
    }
  }
  .lang .btn {
    min-height: 36px;
  }
  .lang,
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .actions {
    justify-content: end;
    /* small phones: the card scrolls, the way on stays in sight */
    position: sticky;
    bottom: calc(-1 * var(--space-4));
    margin-bottom: calc(-1 * var(--space-4));
    padding: var(--space-2) 0 var(--space-4);
    background: var(--surface);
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
    align-self: start;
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
