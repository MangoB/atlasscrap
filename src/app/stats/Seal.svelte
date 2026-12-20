<script lang="ts">
  import Plane from '@lucide/svelte/icons/plane';
  import Landmark from '@lucide/svelte/icons/landmark';
  import Mountain from '@lucide/svelte/icons/mountain';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Camera from '@lucide/svelte/icons/camera';
  import Users from '@lucide/svelte/icons/users';
  import House from '@lucide/svelte/icons/house';
  import Heart from '@lucide/svelte/icons/heart';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import Repeat from '@lucide/svelte/icons/repeat';
  import Route from '@lucide/svelte/icons/route';
  import Luggage from '@lucide/svelte/icons/luggage';
  import CalendarHeart from '@lucide/svelte/icons/calendar-heart';
  import Image from '@lucide/svelte/icons/image';
  import ShieldCheck from '@lucide/svelte/icons/shield-check';
  import Handshake from '@lucide/svelte/icons/handshake';
  import Lock from '@lucide/svelte/icons/lock';
  import type { BadgeId } from '../../lib/stats/badges';

  /** A stamp-book seal; tier 0 = locked (dashed), 1-3 bronze/silver/gold ring, single = 1 of 1. */
  let {
    id,
    tier,
    max,
    secret = false,
    size = 88,
  }: { id: BadgeId; tier: number; max: number; secret?: boolean; size?: number } = $props();

  const ICONS = {
    globetrotter: Plane,
    siam: Landmark,
    dragon: Mountain,
    storyteller: BookOpen,
    shutterbug: Camera,
    squad: Users,
    secondHome: House,
    dreamer: Heart,
    dreamCome: Sparkles,
    regular: Repeat,
    multiStop: Route,
    longHaul: Luggage,
    goldenYear: CalendarHeart,
    mapArtist: Image,
    safetyFirst: ShieldCheck,
    rideOrDie: Handshake,
  } as const;
  const Icon = $derived(tier === 0 && secret ? Lock : ICONS[id]);
  // ring: single-level badges look gold once earned (they are complete)
  const ring = $derived(
    tier === 0 ? 'locked' : max === 1 ? 'gold' : ['bronze', 'silver', 'gold'][tier - 1],
  );
</script>

<span class="seal {ring} {id}" style:--size="{size}px" aria-hidden="true">
  <svg viewBox="0 0 100 100">
    <path
      class="edge"
      d="M50.0,2.0 L56.9,6.5 L64.8,4.3 L70.0,10.8 L78.2,11.2 L81.1,18.9 L88.8,21.8 L89.2,30.0 L95.7,35.2 L93.5,43.1 L98.0,50.0 L93.5,56.9 L95.7,64.8 L89.2,70.0 L88.8,78.2 L81.1,81.1 L78.2,88.8 L70.0,89.2 L64.8,95.7 L56.9,93.5 L50.0,98.0 L43.1,93.5 L35.2,95.7 L30.0,89.2 L21.8,88.8 L18.9,81.1 L11.2,78.2 L10.8,70.0 L4.3,64.8 L6.5,56.9 L2.0,50.0 L6.5,43.1 L4.3,35.2 L10.8,30.0 L11.2,21.8 L18.9,18.9 L21.8,11.2 L30.0,10.8 L35.2,4.3 L43.1,6.5Z"
    />
    <circle class="face" cx="50" cy="50" r="36" />
  </svg>
  <span class="icon"><Icon size={size * 0.36} strokeWidth={2} /></span>
</span>

<style>
  .seal {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: var(--size);
    height: var(--size);
    flex: none;
  }
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .edge {
    stroke: var(--ink);
    stroke-width: 2.5;
    stroke-linejoin: round;
  }
  .face {
    fill: var(--surface);
    stroke: var(--ink);
    stroke-width: 2;
  }
  .icon {
    position: relative;
    display: grid;
    color: var(--ink);
  }
  /* follows --size when a parent shrinks the seal (the book on phones) */
  .icon :global(svg) {
    width: calc(var(--size) * 0.36);
    height: calc(var(--size) * 0.36);
  }
  .bronze .edge {
    fill: #d98b5f;
  }
  .silver .edge {
    fill: #c3cad6;
  }
  .gold .edge {
    fill: #f2c230;
  }
  .gold .face {
    fill: #fff7d6;
  }
  .locked .edge {
    fill: var(--track);
    stroke-dasharray: 4 3;
  }
  .locked .face {
    fill: var(--track);
    stroke-dasharray: 4 3;
  }
  .locked .icon {
    color: var(--muted);
  }
</style>
