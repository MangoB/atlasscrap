<script lang="ts">
  import CloudCheck from '@lucide/svelte/icons/cloud-check';
  import UserRound from '@lucide/svelte/icons/user-round';
  import { tick } from 'svelte';
  import { account, signOut } from '../account.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import SignIn from './SignIn.svelte';

  let card: HTMLElement;
  let button: HTMLButtonElement;
  let open = $state(false);

  // the pressed button is replaced by the next state's: focus must not get lost
  const refocus = () => tick().then(() => open && card.querySelector<HTMLElement>('.btn')?.focus());

  function place(e: ToggleEvent) {
    if (e.newState !== 'open') return;
    const at = button.getBoundingClientRect();
    card.style.top = `${at.bottom + 8}px`;
    const view = document.documentElement.clientWidth;
    const width = Math.min(360, view - 16); // as in the style below
    card.style.right = `${Math.min(view - at.right, view - width - 8)}px`; // never off the left edge
  }
</script>

<svelte:window onresize={() => open && card.hidePopover()} />

<button
  type="button"
  class={['btn chip', { on: account.signedIn }]}
  bind:this={button}
  popovertarget="account-card"
  aria-expanded={open}
  title={t(account.signedIn ? 'account.on' : 'account.off')}
>
  <span class="icon" aria-hidden="true">
    {#if account.signedIn}<CloudCheck size={20} strokeWidth={1.75} />
    {:else}<UserRound size={20} strokeWidth={1.75} />{/if}
  </span>
  <span class="text">{t(account.signedIn ? 'account.on' : 'account.signInShort')}</span>
</button>

<div
  id="account-card"
  class="card sticker"
  popover="auto"
  role="dialog"
  aria-labelledby="account-title"
  bind:this={card}
  onbeforetoggle={place}
  ontoggle={(e) => (open = e.newState === 'open')}
>
  <h2 id="account-title">{t('account.title')}</h2>
  <p class={['state', { on: account.signedIn }]} role="status">
    <span class="dot" aria-hidden="true"></span>{t(account.signedIn ? 'account.on' : 'account.off')}
  </p>
  {#if account.signedIn}
    {#if account.email}<p class="email">{account.email}</p>{/if}
    <p class="hint">{t('account.lasts')}</p>
    <div class="row">
      <a class="btn btn-primary" href="#/settings" onclick={() => card.hidePopover()}>
        {t('account.backups')}
      </a>
      <button
        type="button"
        class="btn"
        onclick={async () => {
          await signOut();
          await refocus();
        }}
      >
        {t('account.signOut')}
      </button>
    </div>
  {:else}
    {#if !account.email}<p class="hint">{t('account.why')}</p>{/if}
    <SignIn ondone={refocus} />
  {/if}
  <!-- the only way there on the smallest phones (see TopBar) -->
  <p class="settings">
    <a href="#/settings" onclick={() => card.hidePopover()}>{t('nav.settings')}</a>
  </p>
</div>

<style>
  .chip {
    position: relative;
    white-space: nowrap;
  }
  .icon {
    display: grid;
  }
  .chip.on {
    background: var(--ok-soft);
  }
  .card {
    position: fixed;
    inset: auto;
    margin: 0;
    width: min(360px, calc(100vw - 16px));
    max-height: calc(100dvh - 80px);
    overflow: auto;
    padding: var(--space-4) var(--space-5);
    color: var(--ink);
  }
  .card:popover-open {
    display: grid;
    gap: var(--space-2);
  }
  h2,
  p {
    margin: 0;
  }
  h2 {
    font-size: 20px;
  }
  .state {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    font-weight: 600;
  }
  .dot {
    width: 12px;
    height: 12px;
    flex: none;
    border: 2px solid var(--muted);
    border-radius: 50%;
  }
  .state.on .dot {
    background: var(--ok);
    border-color: var(--ok);
  }
  .email {
    overflow-wrap: anywhere;
  }
  @media (min-width: 360px) {
    .settings {
      display: none;
    }
  }
  .settings a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: var(--primary);
  }
  .hint {
    color: var(--muted);
    font-size: 14px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  /* no room for words: the icon and its green dot say it (the words stay for screen readers) */
  @media (max-width: 700px) {
    .chip {
      width: 44px;
      padding: 0;
    }
    .chip.on::after {
      content: '';
      position: absolute;
      top: 4px;
      right: 4px;
      width: 10px;
      height: 10px;
      border: 2px solid var(--surface);
      border-radius: 50%;
      background: var(--ok);
    }
    .text {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }
</style>
