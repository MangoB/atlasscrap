<script lang="ts">
  import type { Snippet } from 'svelte';
  import Settings from '@lucide/svelte/icons/settings';
  import Trophy from '@lucide/svelte/icons/trophy';
  import { i18n, setLocale, t } from '../../lib/i18n/index.svelte';
  import { badges } from '../badges.svelte';
  import { router } from '../router.svelte';
  import AccountMenu from './AccountMenu.svelte';
  import Mascot from './Mascot.svelte';

  let { breadcrumb, search }: { breadcrumb?: Snippet; search?: Snippet } = $props();
</script>

<header>
  <a class="logo" href="#/map">
    <Mascot size={26} /><span class="word">Atlas<span class="scrap">Scrap</span></span>
  </a>
  {#if breadcrumb}<nav aria-label={t('nav.breadcrumb')}>{@render breadcrumb()}</nav>{/if}
  <div class="search">{@render search?.()}</div>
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
      EN
    </button>
  </div>
  <a
    class="btn btn-icon stats"
    href={badges.unseen ? '#/stats?tab=book' : '#/stats'}
    aria-current={router.route.name === 'stats' ? 'page' : undefined}
    aria-label={t(badges.unseen ? 'nav.statsNew' : 'nav.stats')}
    title={t(badges.unseen ? 'nav.statsNew' : 'nav.stats')}
  >
    <Trophy size={20} strokeWidth={1.75} aria-hidden="true" />
    {#if badges.unseen}<span class="dot" aria-hidden="true"></span>{/if}
  </a>
  <AccountMenu />
  <a
    class="btn btn-icon gear"
    href="#/settings"
    aria-current={router.route.name === 'settings' ? 'page' : undefined}
    aria-label={t('nav.settings')}
    title={t('nav.settings')}
  >
    <Settings size={20} strokeWidth={1.75} aria-hidden="true" />
  </a>
</header>

<style>
  .stats {
    position: relative;
  }
  .dot {
    position: absolute;
    top: 4px;
    right: 4px;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--map-visited);
    border: 2px solid var(--surface);
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
    min-height: 64px;
    padding: var(--space-2) var(--space-4);
    background: var(--surface);
    border-bottom: var(--border-w) solid var(--ink);
  }
  .logo {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-family: var(--font-head);
    font-weight: 700;
    font-size: 22px;
    color: var(--ink);
    text-decoration: none;
  }
  .scrap {
    color: var(--map-visited); /* 4.23:1, large bold text only */
  }
  nav {
    min-width: 0;
  }
  .search {
    flex: 1;
    min-width: 160px;
    display: flex;
    justify-content: center;
  }
  .lang {
    display: flex;
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    box-shadow: 2px 2px 0 var(--ink);
    overflow: hidden;
  }
  .lang .btn {
    min-height: 40px;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    transform: none;
  }
  .lang .btn[aria-pressed='false'] {
    background: var(--surface);
  }
  /* tablets: one row, the search gives way. The language switch is in the welcome card and in
     settings; whether you are signed in stays in words */
  @media (max-width: 1000px) {
    header {
      flex-wrap: nowrap;
      gap: var(--space-2);
    }
    .lang {
      display: none;
    }
    .search {
      min-width: 0;
    }
  }
  /* phones: one row. The mascot is the home link (the name stays for screen readers) */
  @media (max-width: 700px) {
    header {
      min-height: 56px;
      padding: var(--space-2) var(--space-3);
    }
    .word {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    /* large text: the breadcrumb gives way, never the buttons */
    nav {
      overflow: clip;
      overflow-clip-margin: 6px;
      white-space: nowrap;
    }
    .logo,
    header > .btn-icon,
    header > :global(.chip) {
      flex: none;
    }
  }
  /* the smallest phones: settings is a link in the account card, so the search keeps its room */
  @media (max-width: 359px) {
    .gear {
      display: none;
    }
  }
  a.btn {
    color: var(--ink);
  }
</style>
