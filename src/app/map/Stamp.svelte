<script module lang="ts">
  // marking many places in a row: only the first one shows the tool
  const QUICK = 1500;
  let last = -Infinity;
  function first() {
    const now = performance.now();
    const quick = now - last <= QUICK;
    last = now;
    return !quick;
  }
</script>

<script lang="ts">
  import Footprints from '@lucide/svelte/icons/footprints';
  import House from '@lucide/svelte/icons/house';
  import Heart from '@lucide/svelte/icons/heart';
  import type { Status } from '../../lib/db/schema';
  import { t } from '../../lib/i18n/index.svelte';

  /** A rubber stamp that pops onto a place just marked, with a little confetti for a new stamp. */
  let {
    x,
    y,
    status,
    confetti,
    ondone,
  }: {
    x: number;
    y: number;
    status: Exclude<Status, 'none'>;
    confetti: boolean;
    ondone: () => void;
  } = $props();

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tool = first() && !still;
  const CONTACT = 150; // ms until the tool touches the map (36% of `press`)
  const COLORS = ['--map-visited', '--map-lived', '--map-want', '--map-water'];

  // decorative: own tiny particle loop (no dependency); stops itself and never runs under reduced motion
  function burst(canvas: HTMLCanvasElement) {
    if (still || !confetti) return;
    const css = getComputedStyle(canvas);
    const colors = COLORS.map((c) => css.getPropertyValue(c).trim() || '#e03a64');
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const box = canvas.parentElement!.getBoundingClientRect();
    canvas.width = box.width * dpr;
    canvas.height = box.height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const parts = Array.from({ length: 28 }, (_, i) => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
      const v = 3 + Math.random() * 4;
      return {
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        r: Math.random() * 6,
        s: 5 + Math.random() * 4,
        c: colors[i % colors.length],
      };
    });
    let frame = 0;
    let raf = 0;
    const tick = () => {
      ctx.clearRect(0, 0, box.width, box.height);
      frame++;
      for (const p of parts) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.25;
        p.vx *= 0.98;
        p.r += 0.15;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - frame / 55);
        ctx.fillStyle = p.c;
        ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (frame < 55) raf = requestAnimationFrame(tick);
    };
    const wait = setTimeout(tick, tool ? CONTACT : 0);
    return () => {
      clearTimeout(wait);
      cancelAnimationFrame(raf);
    };
  }

  $effect(() => {
    const done = setTimeout(ondone, 1300);
    return () => clearTimeout(done);
  });
</script>

{#if confetti && !still}<canvas class="confetti" aria-hidden="true" {@attach burst}></canvas>{/if}
{#if tool}
  <div class={['tool', status]} style:left="{x}px" style:top="{y}px" aria-hidden="true">
    <svg viewBox="0 0 80 92" width="80" height="92">
      <path
        class="wood"
        d="M40 3c10 0 17 7 17 15 0 7-5 10-7 16-2 7-1 14 2 20H28c3-6 4-13 2-20-2-6-7-9-7-16C23 10 30 3 40 3Z"
      />
      <path class="shine" d="M31 14c1-3 4-5 7-5" />
      <rect class="wood" x="10" y="53" width="60" height="18" rx="5" />
      <rect class="rubber" x="6" y="71" width="68" height="13" rx="3" />
    </svg>
  </div>
{/if}
<div
  class={['stamp', status, { pressed: tool }]}
  style:left="{x}px"
  style:top="{y}px"
  aria-hidden="true"
>
  <span class="ring">
    {#if status === 'visited'}<Footprints size={20} />{:else if status === 'lived'}<House
        size={20}
      />{:else}<Heart size={18} />{/if}
    <span class="word">{t(`status.${status}`)}</span>
  </span>
</div>

<style>
  .confetti {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 6;
  }
  .stamp {
    position: absolute;
    z-index: 7;
    pointer-events: none;
    translate: -50% -50%;
    rotate: -12deg;
    animation:
      pop 420ms cubic-bezier(0.2, 1.4, 0.4, 1) both,
      fade 200ms 1100ms ease-in forwards;
  }
  /* the mark shows as the tool lifts off it */
  .stamp.pressed {
    animation:
      pop 260ms 180ms cubic-bezier(0.2, 1.4, 0.4, 1) both,
      fade 200ms 1100ms ease-in forwards;
  }
  .tool {
    position: absolute;
    z-index: 8;
    pointer-events: none;
    translate: -50% -84px; /* the rubber's lower edge sits on the point */
    transform-origin: 50% 84px;
    animation: press 420ms both;
  }
  .tool svg {
    display: block;
    overflow: visible;
  }
  .wood {
    fill: #f0b26a;
    stroke: var(--ink);
    stroke-width: 2.5;
    stroke-linejoin: round;
  }
  .shine {
    fill: none;
    stroke: #fff;
    stroke-width: 3;
    stroke-linecap: round;
  }
  .rubber {
    fill: var(--stamp);
    stroke: var(--ink);
    stroke-width: 2.5;
  }
  .ring {
    display: grid;
    place-items: center;
    align-content: center;
    width: 76px;
    height: 76px;
    border-radius: 50%;
    border: 3px double var(--stamp);
    background: rgb(255 255 255 / 0.92);
    color: var(--stamp);
    font-family: var(--font-head);
    font-weight: 700;
    font-size: 13px;
    line-height: 1.2;
    text-align: center;
  }
  .visited {
    --stamp: var(--map-visited);
  }
  .lived {
    --stamp: var(--map-lived);
  }
  .want {
    --stamp: var(--map-want-stripe);
  }
  .want .ring {
    width: 60px;
    height: 60px;
    font-size: 11px;
  }
  @keyframes press {
    from {
      transform: translate(26px, -64px) rotate(22deg);
      opacity: 0;
      animation-timing-function: cubic-bezier(0.5, 0, 0.9, 0.6);
    }
    15% {
      opacity: 1;
    }
    36% {
      transform: none;
    }
    46% {
      transform: scale(1.06, 0.88);
    }
    58% {
      transform: none;
      opacity: 1;
      animation-timing-function: cubic-bezier(0.2, 0.6, 0.4, 1);
    }
    to {
      transform: translate(-14px, -70px) rotate(-14deg);
      opacity: 0;
    }
  }
  @keyframes pop {
    from {
      scale: 1.8;
      opacity: 0;
    }
    60% {
      scale: 0.92;
      opacity: 1;
    }
    to {
      scale: 1;
      opacity: 1;
    }
  }
  @keyframes fade {
    to {
      opacity: 0;
    }
  }
  /* reduced motion: no scale, no confetti; the stamp shows, then fades */
  @media (prefers-reduced-motion: reduce) {
    .stamp {
      rotate: none;
      animation: fade 200ms 1000ms forwards !important;
    }
  }
</style>
