<script lang="ts">
  import { displayYear, parsePartial, toCeYear, type Era } from '../../lib/dates';
  import { i18n, t } from '../../lib/i18n/index.svelte';
  import { untrack } from 'svelte';

  interface Props {
    id: string;
    legend: string;
    value: string; // stored CE form: '' | 'YYYY' | 'YYYY-MM' | 'YYYY-MM-DD'; 'invalid' when the year can't be used
    era: Era;
    invalid?: boolean;
    describedby?: string;
    onchange: (value: string) => void;
  }
  let { id, legend, value, era, invalid = false, describedby, onchange }: Props = $props();

  const parsed = $derived(parsePartial(value));
  const be = $derived(i18n.locale === 'th' && era === 'be');

  // Year text is local while typing; month/day follow the stored value.
  let yearText = $state('');
  // only when the stored value or the era/locale changes (never while the user's text is being edited)
  $effect(() => {
    const y = parsed ? String(displayYear(parsed.year, i18n.locale, era)) : null;
    untrack(() => {
      if (y !== null && y !== yearText) yearText = y;
    });
  });

  const monthNames = $derived(
    Array.from({ length: 12 }, (_, m) =>
      new Intl.DateTimeFormat(i18n.locale, { month: 'long', timeZone: 'UTC' }).format(
        Date.UTC(2000, m, 1),
      ),
    ),
  );
  const pad = (n: number) => String(n).padStart(2, '0');

  function emit(year: string, month: number | undefined, day: number | undefined) {
    if (!year.trim()) return onchange('');
    if (!/^\d{4}$/.test(year.trim())) return onchange('invalid');
    const ce = toCeYear(Number(year), be ? 'be' : 'ce');
    if (ce < 1000 || ce > 9999) return onchange('invalid');
    if (month === undefined) return onchange(String(ce));
    // a day that doesn't exist in the new month is dropped instead of making the date invalid
    const keepDay =
      day !== undefined && parsePartial(`${ce}-${pad(month)}-${pad(day)}`) ? day : undefined;
    onchange(`${ce}-${pad(month)}${keepDay ? `-${pad(keepDay)}` : ''}`);
  }
  const num = (s: string) => (s ? Number(s) : undefined);
</script>

<fieldset aria-describedby={describedby}>
  <legend>{legend}</legend>
  <label>
    <span>{be ? t('trip.yearBe') : t('trip.yearCe')}</span>
    <input
      id="{id}-year"
      inputmode="numeric"
      maxlength="4"
      autocomplete="off"
      bind:value={yearText}
      oninput={(e) => emit(e.currentTarget.value, parsed?.month, parsed?.day)}
      aria-invalid={invalid || undefined}
    />
  </label>
  <label>
    <span>{t('trip.month')}</span>
    <select
      value={parsed?.month ? String(parsed.month) : ''}
      disabled={!parsed}
      onchange={(e) => emit(yearText, num(e.currentTarget.value), undefined)}
    >
      <option value="">{t('trip.any')}</option>
      {#each monthNames as name, m (m)}<option value={String(m + 1)}>{name}</option>{/each}
    </select>
  </label>
  <label>
    <span>{t('trip.day')}</span>
    <select
      value={parsed?.day ? String(parsed.day) : ''}
      disabled={!parsed?.month}
      onchange={(e) => emit(yearText, parsed?.month, num(e.currentTarget.value))}
    >
      <option value="">{t('trip.any')}</option>
      {#if parsed?.month}
        {#each Array.from({ length: new Date(Date.UTC(parsed.year, parsed.month, 0)).getUTCDate() }, (_, d) => d + 1) as d (d)}
          <option value={String(d)}>{d}</option>
        {/each}
      {/if}
    </select>
  </label>
</fieldset>

<style>
  fieldset {
    display: flex;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    font-weight: 600;
    margin-bottom: var(--space-1);
  }
  label {
    display: grid;
    gap: 2px;
    font-size: 14px;
    color: var(--muted);
  }
  input,
  select {
    height: 36px;
    padding: 0 var(--space-2);
    border: 1px solid var(--control-border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--ink);
  }
  input {
    width: 7ch;
  }
  [aria-invalid='true'] {
    border-color: var(--danger);
  }
</style>
