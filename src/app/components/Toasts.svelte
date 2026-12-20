<script lang="ts">
  import { dismissToast, pauseToasts, toasts } from './toast.svelte';
  import Mascot from './Mascot.svelte';

  // celebrations get the mascot
  const CHEER = new Set(['badge', 'levelup', 'firstMark']);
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
    <div class="toast" class:cheer={toast.key && CHEER.has(toast.key)}>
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
  .toast.cheer {
    border-left-color: var(--map-want);
    padding-left: var(--space-3);
    gap: var(--space-3);
  }
  .toast .btn {
    white-space: nowrap;
    min-height: 36px;
  }
  /* phones: the bottom holds the passport card or the region sheet, so toasts drop in from the top */
  @media (max-width: 700px) {
    .toasts {
      top: 128px; /* below the two-row top bar */
      bottom: auto;
      width: calc(100vw - 2 * var(--space-3));
    }
  }
  @keyframes rise {
    from {
      translate: 0 12px;
      opacity: 0;
    }
  }
</style>
