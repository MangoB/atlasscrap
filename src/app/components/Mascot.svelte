<script lang="ts">
  /** "Stampy" (น้องแสตมป์): a postage stamp with a face. Decorative only. */
  let {
    variant = 'idle',
    size = 64,
  }: { variant?: 'idle' | 'wave' | 'wow' | 'sleepy' | 'worried'; size?: number } = $props();
  const uid = $props.id();
</script>

<svg
  class="mascot"
  width={size}
  height={size * 1.1875}
  viewBox="0 0 64 76"
  aria-hidden="true"
  focusable="false"
>
  <defs>
    <!-- perforated stamp edge: punch circles out of the paper -->
    <mask id="perf-{uid}">
      <rect x="0" y="0" width="64" height="76" fill="#fff" />
      {#each [12, 20, 28, 36, 44, 52] as x (x)}
        <circle cx={x} cy="6" r="2.6" fill="#000" /><circle cx={x} cy="70" r="2.6" fill="#000" />
      {/each}
      {#each [14, 22, 30, 38, 46, 54, 62] as y (y)}
        <circle cx="6" cy={y} r="2.6" fill="#000" /><circle cx="58" cy={y} r="2.6" fill="#000" />
      {/each}
    </mask>
  </defs>
  {#if variant === 'wave' || variant === 'wow'}
    <path d="M57 40 q7 -6 5 -14" class="line" />
  {/if}
  {#if variant === 'wow'}
    <path d="M7 40 q-7 -6 -5 -14" class="line" />
  {/if}
  <g mask="url(#perf-{uid})">
    <rect x="6" y="6" width="52" height="64" rx="3" class="paper" />
  </g>
  <rect x="12" y="12" width="40" height="52" rx="4" class="frame" />
  <!-- postmark -->
  <g class="mark">
    <circle cx="48" cy="20" r="7" />
    <path d="M38 30 q4 -3 8 0 t8 0 M38 34 q4 -3 8 0 t8 0" />
  </g>
  <circle cx="22" cy="48" r="3.6" class="cheek" />
  <circle cx="42" cy="48" r="3.6" class="cheek" />
  {#if variant === 'sleepy'}
    <path d="M22 42 q3 3 6 0 M36 42 q3 3 6 0" class="line" />
  {:else if variant === 'worried'}
    <path d="M21 37 l6 -2 M43 37 l-6 -2" class="line" />
    <ellipse cx="25" cy="42" rx="2.4" ry="3.2" class="ink" />
    <ellipse cx="39" cy="42" rx="2.4" ry="3.2" class="ink" />
  {:else}
    <ellipse cx="25" cy="42" rx="2.4" ry="3.4" class="ink" />
    <ellipse cx="39" cy="42" rx="2.4" ry="3.4" class="ink" />
  {/if}
  {#if variant === 'wow'}
    <ellipse cx="32" cy="52" rx="3.2" ry="4" class="ink" />
  {:else if variant === 'worried'}
    <path d="M27 54 q5 -4 10 0" class="line" />
  {:else if variant === 'sleepy'}
    <path d="M29 52 h6" class="line" />
  {:else}
    <path d="M27 51 q5 5 10 0" class="line" />
  {/if}
</svg>

<style>
  .mascot {
    flex: none;
    overflow: visible;
  }
  .paper {
    fill: var(--surface);
    stroke: var(--ink);
    stroke-width: 5; /* half is masked away at the perforations */
  }
  .frame {
    fill: none;
    stroke: var(--map-border);
    stroke-width: 1.5;
    stroke-dasharray: 3 3;
  }
  .mark circle,
  .mark path {
    fill: none;
    stroke: var(--map-visited);
    stroke-width: 1.8;
  }
  .cheek {
    fill: var(--blush);
  }
  .ink {
    fill: var(--ink);
  }
  .line {
    fill: none;
    stroke: var(--ink);
    stroke-width: 2.4;
    stroke-linecap: round;
  }
</style>
