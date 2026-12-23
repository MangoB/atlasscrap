<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import Star from '@lucide/svelte/icons/star';
  import { t } from '../../lib/i18n/index.svelte';
  import { tierKey, type BadgeState } from '../../lib/stats/badges';
  import { badges, markBookSeen } from '../badges.svelte';
  import { formatWhen } from '../settings/when';
  import Seal from './Seal.svelte';

  let { list }: { list: BadgeState[] } = $props();

  type Key = Parameters<typeof t>[0];
  const name = (b: BadgeState) =>
    b.secret && !b.tier ? t('badge.secret') : t(`badge.${b.id}.name` as Key);
  const rule = (b: BadgeState, n: number | null) =>
    b.secret && !b.tier ? t('badge.secretRule') : t(`badge.${b.id}.rule` as Key, { n: n ?? 0 });
  const tierText = (b: BadgeState) =>
    !b.tier
      ? t('badge.locked')
      : b.max === 1
        ? t('badge.earned')
        : t(`badge.tier.${b.tier}` as Key);
  // the label a screen reader hears: "นักบินโลก, เงิน" / "ข้ามทวีป, ยังไม่ได้, 3/10"
  const label = (b: BadgeState) =>
    [name(b), tierText(b), b.next !== null && !(b.secret && !b.tier) ? `${b.value}/${b.next}` : '']
      .filter(Boolean)
      .join(', ');

  const earned = $derived(list.filter((b) => b.tier > 0).length);
  const gold = $derived(list.filter((b) => b.max > 1 && b.tier === b.max).length);
  // earned first (highest tier first), then the closest to earning
  const sorted = $derived(
    list.toSorted(
      (a, b) =>
        b.tier / b.max - a.tier / a.max ||
        (b.next ? b.value / b.next : 0) - (a.next ? a.value / a.next : 0),
    ),
  );

  let open = $state<BadgeState | null>(null);
  const earnedAt = $derived(open && badges.at[tierKey(open.id, open.tier)]);
  let dialog: HTMLDialogElement | undefined = $state();
  function show(b: BadgeState) {
    open = b;
    dialog?.showModal();
  }
  // looking at the book clears the "new stamp" dot on Stats
  $effect(() => {
    if (badges.unseen) markBookSeen();
  });
</script>

<p class="summary">
  {t('book.summary', { x: earned, n: list.length, g: gold })}
</p>
<ul class="grid">
  {#each sorted as b (b.id)}
    <li>
      <button class={['cell', { got: b.tier > 0 }]} onclick={() => show(b)} aria-label={label(b)}>
        <Seal id={b.id} tier={b.tier} max={b.max} secret={b.secret} />
        <span class="name">{name(b)}</span>
        <span class="tier">
          {#if b.tier && b.max > 1}
            {#each [1, 2, 3].slice(0, b.max) as i (i)}
              <Star size={12} class={i <= b.tier ? 'on' : 'off'} aria-hidden="true" />
            {/each}
          {/if}
          {tierText(b)}
        </span>
        {#if b.next !== null && !(b.secret && !b.tier)}
          <span class="prog">{t('badge.progress', { x: b.value, n: b.next })}</span>
        {/if}
      </button>
    </li>
  {/each}
</ul>

<dialog
  bind:this={dialog}
  closedby="any"
  aria-labelledby="seal-title"
  onclose={() => (open = null)}
>
  {#if open}
    <button
      class="btn btn-icon close"
      onclick={() => dialog?.close()}
      aria-label={t('common.close')}
      title={t('common.close')}
    >
      <X size={20} aria-hidden="true" />
    </button>
    <Seal id={open.id} tier={open.tier} max={open.max} secret={open.secret} size={140} />
    <h2 id="seal-title">{name(open)}</h2>
    <p class="tier">{tierText(open)}</p>
    {#if open.tier}
      <p class="when">
        {earnedAt ? t('badge.earnedAt', { date: formatWhen(earnedAt, true) }) : t('badge.noDate')}
      </p>
    {/if}
    {#if open.next !== null}
      <p>{rule(open, open.next)}</p>
      {#if !(open.secret && !open.tier)}
        <span
          class="bar"
          role="progressbar"
          aria-label={name(open)}
          aria-valuemin="0"
          aria-valuemax={open.next}
          aria-valuenow={Math.min(open.value, open.next)}
        >
          <span class="fill" style:width="{Math.min(100, (open.value / open.next) * 100)}%"></span>
        </span>
        <p class="prog">{t('badge.progress', { x: open.value, n: open.next })}</p>
      {/if}
    {:else}
      <p>{rule(open, open.steps[open.steps.length - 1])}</p>
      <p class="top">{t('badge.top')}</p>
    {/if}
  {/if}
</dialog>

<style>
  .summary {
    margin: 0 0 var(--space-4);
    font-family: var(--font-head);
    font-weight: 600;
    font-size: 1.125rem;
  }
  .grid {
    display: grid;
    /* 16 stamps: 4 or 8 to a row leave no gap at the end */
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--space-3);
    margin: 0;
    padding: var(--space-4);
    list-style: none;
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-2);
    /* passport page: faint dotted grid */
    background-image: radial-gradient(var(--track) 1.5px, transparent 1.5px);
    background-size: 18px 18px;
  }
  .cell {
    display: grid;
    justify-items: center;
    gap: var(--space-1);
    width: 100%;
    min-height: 44px;
    padding: var(--space-3) var(--space-2);
    background: transparent;
    border: 0;
    border-radius: var(--radius-lg);
    color: var(--ink);
    font: inherit;
    text-align: center;
    cursor: pointer;
  }
  .cell:hover {
    background: var(--soft);
  }
  .cell.got :global(.seal) {
    transform: rotate(-6deg);
  }
  li:nth-child(odd) .cell.got :global(.seal) {
    transform: rotate(5deg);
  }
  .name {
    font-family: var(--font-head);
    font-weight: 700;
  }
  .tier,
  .prog {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--muted);
    font-size: 0.8125rem;
  }
  .tier :global(.on) {
    fill: #f2c230;
    color: var(--ink);
  }
  .tier :global(.off) {
    color: var(--muted);
  }
  dialog {
    width: min(380px, calc(100vw - 2 * var(--space-4)));
    padding: var(--space-5);
    text-align: center;
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-xl);
    box-shadow: var(--shadow-2);
  }
  dialog[open] {
    display: grid;
    justify-items: center;
    gap: var(--space-2);
  }
  dialog h2,
  dialog p {
    margin: 0;
  }
  .close {
    justify-self: end;
  }
  /* the seal lands like a rubber stamp when the page opens */
  dialog[open] > :global(.seal) {
    animation: drop 360ms cubic-bezier(0.2, 1.4, 0.4, 1) both;
  }
  @keyframes drop {
    from {
      transform: scale(1.5) rotate(-12deg);
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    dialog[open] > :global(.seal) {
      animation: none;
    }
  }
  .when {
    font-size: 14px;
    color: var(--muted);
  }
  .bar {
    display: block;
    width: 100%;
    height: 12px;
    background: var(--track);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: var(--map-visited);
  }
  .top {
    font-family: var(--font-head);
    font-weight: 700;
    color: var(--map-visited);
  }
  @media (min-width: 1200px) {
    .grid {
      grid-template-columns: repeat(8, minmax(0, 1fr));
    }
  }
  @media (max-width: 700px) {
    .grid {
      grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
      padding: var(--space-2);
    }
    .cell :global(.seal) {
      --size: 64px !important;
    }
    /* bottom sheet on phones: easy to reach and to swipe the eyes down to */
    dialog {
      width: 100%;
      max-width: 100%;
      margin: auto 0 0;
      border-radius: var(--radius-xl) var(--radius-xl) 0 0;
      border-bottom: 0;
      padding-bottom: calc(var(--space-5) + env(safe-area-inset-bottom));
    }
  }
</style>
