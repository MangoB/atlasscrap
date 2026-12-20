<script lang="ts">
  import { t } from '../../lib/i18n/index.svelte';

  let { never, onlater }: { never: boolean; onlater: () => void } = $props();
</script>

<div class="reminder" role="status">
  <p>{never ? t('reminder.never') : t('reminder.old')}</p>
  <a class="btn btn-primary" href="#/settings">{t('reminder.now')}</a>
  <button class="btn" onclick={onlater}>{t('reminder.later')}</button>
</div>

<style>
  .reminder {
    position: absolute;
    z-index: 4;
    top: var(--space-3);
    left: 50%;
    transform: translateX(-50%);
    width: max-content;
    max-width: calc(100% - 2 * var(--space-3));
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-3);
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-1);
  }
  /* narrow screens: below the reset-view button instead of over it */
  @media (max-width: 700px) {
    .reminder {
      top: calc(var(--space-3) + 48px);
    }
  }
  p {
    margin: 0;
    flex: 1 1 16ch;
  }
</style>
