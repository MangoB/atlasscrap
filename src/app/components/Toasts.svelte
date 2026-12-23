<script lang="ts">
  import { dismissToast, pauseToasts, toasts } from './toast.svelte';
  import X from '@lucide/svelte/icons/x';
  import { t } from '../../lib/i18n/index.svelte';
  import Mascot from './Mascot.svelte';

  // celebrations get the mascot
  const CHEER = new Set(['cheer']);
</script>

<div
  class="toasts"
  role="status"
  aria-live="polite"
  onpointerenter={() => pauseToasts(true)}
  onpointerleave={() => pauseToasts(false)}
  onfocusin={() => pauseToasts(true)}
  onfocusout={() => pauseToasts(false)}
>
  {#each toasts.list as toast (toast.id)}
    <div class={['toast', { cheer: toast.key && CHEER.has(toast.key) }]}>
      {#if toast.key && CHEER.has(toast.key)}<Mascot variant="wow" size={40} />{/if}
      <span>{toast.message}</span>
      {#if toast.action}
        <button
          class="btn"
          onclick={() => {
            Promise.resolve(toast.action!.run()).catch(() => {});
            dismissToast(toast.id);
          }}
        >
          {toast.action.label}
        </button>
      {/if}
      {#if toast.key !== 'versionchange'}
        <!-- it can cover a control, so there is a way to put it away (not when a reload is the only way on) -->
        <button class="close" aria-label={t('toast.close')} onclick={() => dismissToast(toast.id)}>
          <X size={18} aria-hidden="true" />
        </button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    left: 50%;
    bottom: var(--space-5);
    transform: translateX(-50%);
    display: grid;
    grid-template-columns: minmax(0, 1fr); /* a long toast wraps, it never leaves the screen */
    gap: var(--space-2);
    z-index: 30;
  }
  .toast {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-2) var(--space-2) var(--space-4);
    max-width: min(440px, calc(100vw - 2 * var(--space-4)));
    background: var(--surface);
    color: var(--ink);
    border: var(--border-w) solid var(--ink);
    border-left-width: 8px;
    border-left-color: var(--map-visited);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-1);
    animation: rise 180ms ease-out;
  }
  .toast > span {
    flex: 1;
    min-width: 0;
  }
  .close {
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    margin-left: calc(-1 * var(--space-3));
    padding: 0;
    border: 0;
    border-radius: var(--radius-pill);
    background: none;
    color: var(--ink);
    cursor: pointer;
  }
  .close:hover {
    background: var(--soft);
  }
  .toast.cheer {
    border-left-color: var(--map-want);
    padding-left: var(--space-3);
    gap: var(--space-3);
  }
  .toast .btn {
    white-space: nowrap;
    min-height: 36px;
  }
  /* up to small laptops the passport card fills the bottom left and the middle would cover it */
  @media (max-width: 1240px) {
    .toasts {
      top: 76px; /* below the top bar */
      bottom: auto;
    }
  }
  /* phones: the bottom holds the passport card or the region sheet, so toasts drop in from the top */
  @media (max-width: 700px) {
    .toasts {
      width: calc(100vw - 2 * var(--space-3));
    }
    /* at most two at a time: the map stays in sight */
    .toast:nth-last-child(n + 3) {
      display: none;
    }
  }
  @keyframes rise {
    from {
      translate: 0 12px;
      opacity: 0;
    }
  }
</style>
