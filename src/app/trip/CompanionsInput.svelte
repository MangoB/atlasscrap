<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { t } from '../../lib/i18n/index.svelte';
  import { LIMITS, normalizeCompanions, splitCompanions } from '../../lib/trips';

  interface Props {
    value: string[];
    suggestions: string[];
    onchange: (value: string[]) => void;
  }
  let { value, suggestions, onchange }: Props = $props();

  let text = $state('');
  const options = $derived(
    suggestions.filter((s) => !value.some((v) => v.toLocaleLowerCase() === s.toLocaleLowerCase())),
  );

  function add(parts: string[]) {
    const next = normalizeCompanions([...value, ...parts]);
    if (next.length !== value.length) onchange(next);
  }

  function oninput() {
    // comma (also the Thai/CJK full-width one) commits what was typed before it
    if (!/[,，]/.test(text)) return;
    const parts = splitCompanions(text);
    text = parts.pop() ?? '';
    add(parts);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && text.trim()) {
      e.preventDefault();
      add([text]);
      text = '';
    } else if (e.key === 'Backspace' && !text && value.length) {
      onchange(value.slice(0, -1));
    }
  }
</script>

<div class="field">
  <label for="companions">{t('trip.companions')}</label>
  <div class="box">
    <ul aria-label={t('trip.companions')}>
      {#each value as name (name)}
        <li>
          {name}
          <button
            type="button"
            aria-label={t('trip.removeCompanion', { name })}
            onclick={() => onchange(value.filter((v) => v !== name))}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </li>
      {/each}
    </ul>
    <input
      id="companions"
      list="companion-suggestions"
      autocomplete="off"
      maxlength={LIMITS.companion}
      disabled={value.length >= LIMITS.companions}
      aria-describedby="companions-hint"
      bind:value={text}
      {oninput}
      {onkeydown}
      onblur={() => {
        if (text.trim()) add([text]);
        text = '';
      }}
    />
  </div>
  <datalist id="companion-suggestions">
    {#each options as s (s)}<option value={s}></option>{/each}
  </datalist>
  <p id="companions-hint" class="hint">{t('trip.companionsHint')}</p>
</div>

<style>
  .field label {
    font-weight: 600;
  }
  .box {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    padding: var(--space-1);
    border: 1px solid var(--control-border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  ul {
    display: contents;
    list-style: none;
  }
  li {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0 var(--space-1) 0 var(--space-2);
    background: var(--canvas);
    border-radius: var(--radius-sm);
  }
  li button {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 0;
    background: none;
    cursor: pointer;
    color: var(--muted);
  }
  input {
    flex: 1;
    min-width: 12ch;
    height: 30px;
    border: 0;
    outline-offset: 0;
  }
  .hint {
    margin: 2px 0 0;
    font-size: 14px;
    color: var(--muted);
  }
</style>
