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
  let input: HTMLInputElement;
  const options = $derived(
    suggestions.filter((s) => !value.some((v) => v.toLocaleLowerCase() === s.toLocaleLowerCase())),
  );

  function add(parts: string[]) {
    const next = normalizeCompanions([...value, ...parts]);
    if (next.length !== value.length) onchange(next);
  }

  function oninput(e: Event) {
    // comma (also the full-width one) commits what was typed before it; never mid-IME-composition
    if ((e as InputEvent).isComposing || !/[,，]/.test(text)) return;
    const parts = splitCompanions(text);
    text = parts.pop() ?? '';
    add(parts);
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.isComposing || e.keyCode === 229) return; // Enter confirms an IME candidate, not a name
    if (e.key === 'Enter' && text.trim()) {
      e.preventDefault();
      add([text]);
      text = '';
    } else if (e.key === 'Backspace' && !e.repeat && !text && value.length) {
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
            onclick={() => {
              onchange(value.filter((v) => v !== name));
              input.focus(); // the chip's button is gone: keep focus in the field
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </li>
      {/each}
    </ul>
    <input
      bind:this={input}
      id="companions"
      list="companion-suggestions"
      autocomplete="off"
      readonly={value.length >= LIMITS.companions}
      aria-describedby="companions-hint"
      bind:value={text}
      {oninput}
      oncompositionend={(e) => oninput(e)}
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
    border: var(--border-w) solid var(--control-border);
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
    padding: 0 var(--space-1) 0 var(--space-3);
    background: var(--chip-lived);
    border: 1.5px solid var(--ink);
    border-radius: var(--radius-pill);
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
