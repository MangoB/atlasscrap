<script lang="ts">
  // The one way to sign in, in the top bar's account card and in the Drive section.
  import { account, cancelSignIn, signIn } from '../account.svelte';
  import { t } from '../../lib/i18n/index.svelte';

  import { tick } from 'svelte';

  let { ondone }: { ondone?: () => void } = $props();

  let main: HTMLButtonElement;
  // the other buttons go away when pressed: focus must not get lost
  const refocus = () => tick().then(() => main?.focus());

  async function press(choose = false) {
    const done = signIn(choose);
    if (choose) void refocus();
    if (await done) ondone?.();
  }
</script>

<div class="sign-in">
  <p class="hint">
    {account.email ? t('account.before', { email: account.email }) : t('drive.signInHint')}
  </p>
  <div class="row">
    <!-- stays enabled: a second press opens Google's window again when it got lost behind others -->
    <button type="button" class="btn btn-primary" bind:this={main} onclick={() => press()}>
      {t(account.email ? 'account.again' : 'account.signIn')}
    </button>
    {#if account.connecting}
      <button
        type="button"
        class="btn"
        onclick={() => {
          cancelSignIn();
          void refocus();
        }}
      >
        {t('common.cancel')}
      </button>
    {:else if account.email}
      <button type="button" class="btn" onclick={() => press(true)}>{t('account.other')}</button>
    {/if}
  </div>
  <p role="status">{account.connecting ? t('drive.connecting') : ''}</p>
  {#if account.error}<p role="alert" class="error">{t(`drive.err.${account.error}`)}</p>{/if}
</div>

<style>
  .sign-in {
    display: grid;
    gap: var(--space-2);
  }
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  p:empty {
    display: none;
  }
  .hint {
    color: var(--muted);
    font-size: 14px;
  }
  .error {
    color: var(--danger);
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
</style>
