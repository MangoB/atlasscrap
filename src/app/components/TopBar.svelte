<script lang="ts">
  import type { Snippet } from 'svelte';
  import Settings from '@lucide/svelte/icons/settings';
  import { i18n, setLocale, t } from '../../lib/i18n/index.svelte';
  import { router } from '../router.svelte';

  let { breadcrumb, search }: { breadcrumb?: Snippet; search?: Snippet } = $props();
</script>

<header>
  <a class="logo" href="#/map">AtlasScrap</a>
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
    class="btn btn-icon"
    href="#/settings"
    aria-current={router.route.name === 'settings' ? 'page' : undefined}
    aria-label={t('nav.settings')}
    title={t('nav.settings')}
  >
    <Settings size={20} strokeWidth={1.75} aria-hidden="true" />
  </a>
</header>

<style>
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
    min-height: 56px;
    padding: 0 var(--space-4);
    background: var(--surface);
    border-bottom: 1px solid var(--line);
  }
  .logo {
    font-weight: 700;
    color: var(--primary);
    text-decoration: none;
    font-size: 20px;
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
  }
  .lang .btn {
    border-radius: 0;
  }
  .lang .btn:first-child {
    border-radius: var(--radius) 0 0 var(--radius);
  }
  .lang .btn:last-child {
    border-radius: 0 var(--radius) var(--radius) 0;
    margin-left: -1px;
  }
  .lang .btn[aria-pressed='true'] {
    background: var(--primary);
    border-color: var(--primary);
    color: #fff;
  }
  /* narrow screens: search gets its own full-width row under the logo and buttons */
  @media (max-width: 700px) {
    header {
      gap: var(--space-2);
      padding: var(--space-2) var(--space-3);
    }
    .search {
      order: 10;
      flex-basis: 100%;
    }
    .lang {
      margin-left: auto;
    }
  }
  a.btn {
    color: var(--ink);
  }
</style>
