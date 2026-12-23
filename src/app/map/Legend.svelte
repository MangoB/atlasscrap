<script lang="ts" module>
  // the level-up toast is only for the user's own marks on the map (not load, import or another tab)
  let lastMark = 0;
  export const markedByUser = () => (lastMark = Date.now());
  // highest rank already celebrated per ladder, so unmarking and re-marking does not repeat it
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping, never rendered
  const best = new Map<string, number>();
</script>

<script lang="ts">
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronUp from '@lucide/svelte/icons/chevron-up';
  import Star from '@lucide/svelte/icons/star';
  import Share2 from '@lucide/svelte/icons/share-2';
  import { openShare } from '../share/share.svelte';
  import { untrack } from 'svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { rankOf, type RankScale } from '../../lib/stats/rank';
  import { badges } from '../badges.svelte';
  import { showToast, toasts } from '../components/toast.svelte';

  let {
    count,
    hint,
    scale,
    x,
    total,
    ready,
    level = null,
    compact = false,
  }: {
    count: string;
    hint?: string;
    scale: RankScale;
    x: number;
    total: number;
    ready: boolean; // statuses have loaded (before that the count reads 0)
    level?: string | null; // the map shown, so a share starts from it
    compact?: boolean; // little room: one short card until it is opened
  } = $props();
  let open = $state(false); // compact card only
  const STATUSES = ['visited', 'lived', 'want', 'none'] as const;

  // no stamp yet: empty slots point at the stamp book
  const noStamps = $derived(!!badges.list && !badges.list.some((b) => b.tier > 0));
  const rank = $derived(rankOf(scale, x, total));
  const rankName = $derived(t(`rank.${scale}.${rank.level}` as Parameters<typeof t>[0]));

  // celebrate a new best rank right after the user marks a place
  $effect(() => {
    if (!ready) return;
    const key = `${scale}/${total}`;
    const level = rank.level;
    const top = best.get(key);
    // one cheer at a time: a new-stamp toast from the same mark wins (it replaces this one too)
    const cheering = untrack(() => toasts.list.some((x) => x.key === 'cheer'));
    if (top !== undefined && level > top && Date.now() - lastMark < 3000 && !cheering)
      showToast(t('passport.levelup', { rank: rankName }), undefined, 5000, 'cheer');
    if (top === undefined || level > top) best.set(key, level);
  });
</script>

<section class="legend" class:compact class:open aria-label={t('legend.title')}>
  <div class="head">
    <span class="title">{t('passport.title')}</span>
    <span class="rank"><Star size={14} aria-hidden="true" />{rankName}</span>
    {#if x > 0}
      <button
        class="btn btn-icon share"
        onclick={() => openShare(level)}
        aria-label={t('share.open')}
        title={t('share.open')}
      >
        <Share2 size={16} aria-hidden="true" />
      </button>
    {/if}
    {#if compact}
      <button
        class="btn btn-icon toggle"
        onclick={() => (open = !open)}
        aria-expanded={open}
        aria-label={t('passport.details')}
        title={t('passport.details')}
      >
        {#if open}<ChevronDown size={18} aria-hidden="true" />{:else}<ChevronUp
            size={18}
            aria-hidden="true"
          />{/if}
      </button>
    {/if}
  </div>
  <p class="count" aria-live="polite">{count}</p>
  <div
    class="bar"
    role="progressbar"
    aria-label={t('passport.title')}
    aria-valuemin={0}
    aria-valuemax={total}
    aria-valuenow={x}
    aria-valuetext={t('passport.progress', { x, total, rank: rankName })}
  >
    <span style:width="{total ? (x / total) * 100 : 0}%"></span>
  </div>
  <p class="next">
    {rank.toNext
      ? t('passport.next', {
          n: rank.toNext,
          rank: t(`rank.${scale}.${rank.level + 1}` as Parameters<typeof t>[0]),
        })
      : t('passport.top')}
  </p>
  {#if noStamps}
    <a class="slots" href="#/stats?tab=book">
      <span class="slot" aria-hidden="true"></span><span class="slot" aria-hidden="true"
      ></span><span class="slot" aria-hidden="true"></span>
      {t('book.empty')}
    </a>
  {/if}
  <ul>
    {#each STATUSES as s (s)}
      <li class={s}><span class="swatch" aria-hidden="true"></span>{t(`status.${s}`)}</li>
    {/each}
  </ul>
  {#if hint}<p class="keys">{hint}</p>{/if}
</section>

<style>
  .legend {
    position: absolute;
    left: var(--space-4);
    bottom: var(--space-4);
    width: min(340px, calc(100% - 2 * var(--space-4)));
    padding: var(--space-3) var(--space-4);
    background: var(--surface);
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-1);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }
  .share {
    width: 36px;
    height: 36px;
    min-height: 36px;
    flex: none;
  }
  .title {
    flex: 1;
    font-size: 13px;
    color: var(--muted);
  }
  .rank {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-2);
    border: 1.5px solid var(--ink);
    border-radius: var(--radius-pill);
    background: var(--chip-lived);
    font-family: var(--font-head);
    font-weight: 600;
    font-size: 14px;
    white-space: nowrap;
  }
  .count {
    margin: var(--space-1) 0 var(--space-2);
    font-family: var(--font-head);
    font-weight: 700;
    font-size: 17px;
    line-height: 1.35;
  }
  .bar {
    height: 14px;
    border: var(--border-w) solid var(--ink);
    border-radius: var(--radius-pill);
    background: var(--track);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    background:
      repeating-linear-gradient(45deg, transparent 0 6px, rgb(255 255 255 / 0.35) 6px 12px),
      var(--map-visited);
  }
  .slots {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 0 var(--space-2);
    font-family: var(--font-head);
    font-weight: 600;
    font-size: 14px;
    color: var(--ink);
    text-decoration: none;
  }
  .slots:hover {
    text-decoration: underline;
  }
  .slot {
    width: 24px;
    height: 24px;
    flex: none;
    border: 2px dashed var(--muted);
    border-radius: 50%;
  }
  .slot:last-of-type {
    margin-right: 4px;
  }
  .next {
    margin: var(--space-1) 0 var(--space-2);
    font-size: 13px;
    color: var(--muted);
  }
  .keys {
    margin: var(--space-2) 0 0;
    font-size: 12px;
    color: var(--muted);
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: 14px;
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-2) 0 var(--space-1);
    border: 1.5px solid var(--control-border);
    border-radius: var(--radius-pill);
  }
  .swatch {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 1.5px solid var(--ink);
    background: var(--map-none);
  }
  .visited .swatch {
    background: var(--map-visited);
  }
  .lived .swatch {
    background: var(--map-lived);
  }
  .want .swatch {
    background: repeating-linear-gradient(
      45deg,
      var(--map-want) 0 2.5px,
      var(--map-want-stripe) 2.5px 4px
    );
  }
  .toggle {
    width: 36px;
    height: 36px;
    min-height: 36px;
    flex: none;
  }
  /* compact: count and bar only, so the map keeps the space; the button shows the rest */
  .compact {
    left: var(--space-3);
    bottom: var(--space-3);
    width: min(340px, calc(100% - 2 * var(--space-3) - 60px)); /* clear of the zoom buttons */
    padding: var(--space-2) var(--space-3);
  }
  .compact :is(.keys, .title) {
    display: none; /* keyboard shortcuts are an aid for the full card */
  }
  .compact .head {
    float: right;
    margin-left: var(--space-2);
  }
  .compact:not(.open) :is(.next, .slots, ul, .share, .rank) {
    display: none;
  }
  .compact .count {
    margin: 0 0 var(--space-1);
    font-size: 15px;
    min-height: 36px;
    align-content: center;
  }
  .compact .bar {
    clear: both;
    height: 10px;
  }
  /* phones: a strip under the map, so it covers no place */
  @media (max-width: 700px) {
    .legend {
      position: static;
      width: auto;
      border-width: var(--border-w) 0 0;
      border-radius: 0;
      box-shadow: none;
    }
  }
</style>
