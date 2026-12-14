<script lang="ts">
  import { dismissToast, pauseToasts, toasts } from './toast.svelte';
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
    <div class="toast">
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
    background: var(--ink);
    color: #fff;
    border-radius: var(--radius);
    box-shadow: var(--shadow-2);
  }
  .toast .btn {
    white-space: nowrap;
    background: transparent;
    color: #fff;
    border-color: #fff;
  }
</style>
