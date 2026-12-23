<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { setCaption } from '../../lib/db/services';
  import { LIMITS } from '../../lib/trips';
  import { showToast } from '../components/toast.svelte';
  import { t } from '../../lib/i18n/index.svelte';

  let { photoId, caption, label }: { photoId: string; caption: string; label: string } = $props();
  // local while typing: a database refresh must never overwrite unsaved keystrokes
  let value = $state(untrack(() => caption));
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    setCaption(photoId, value).catch(() => showToast(t('photos.saveFailed')));
  }
  function oninput() {
    clearTimeout(timer);
    timer = setTimeout(flush, 500);
  }
  onDestroy(() => timer && flush());
</script>

<input
  class="caption"
  type="text"
  maxlength={LIMITS.caption}
  placeholder={t('photos.captionPlaceholder')}
  aria-label={label}
  bind:value
  {oninput}
  onblur={() => timer && flush()}
  onkeydown={(e) => e.key === 'Enter' && e.preventDefault()}
/>

<style>
  .caption {
    width: 100%;
    min-height: 36px;
    padding: 0 var(--space-2);
    border: 1.5px solid var(--control-border);
    border-radius: var(--radius-sm);
    font: inherit;
    font-size: 14px;
  }
  @media (pointer: coarse) {
    .caption {
      font-size: 16px; /* smaller makes iOS zoom the page on focus */
    }
  }
</style>
