<script lang="ts">
  // Decoration: the name always stands next to it.
  import { COMPANION_COLORS, initialOf } from '../../lib/companions';
  import { lookOf } from './companions.svelte';

  let { name, size = 36 }: { name: string; size?: number } = $props();
  const look = $derived(lookOf(name));
</script>

<span
  class="avatar"
  aria-hidden="true"
  data-initial={look.url ? undefined : initialOf(name)}
  style:width="{size}px"
  style:height="{size}px"
  style:font-size="{size * 0.45}px"
  style:background={COMPANION_COLORS[look.color]}
>
  {#if look.url}
    <img src={look.url} alt="" draggable="false" />
  {/if}
</span>

<style>
  .avatar {
    display: inline-grid;
    place-items: center;
    flex: none;
    overflow: hidden;
    padding: 2px; /* the colour stays as a ring around a photo */
    color: var(--ink);
    border: 1.5px solid var(--ink);
    border-radius: 50%;
    font-family: var(--font-head);
    font-weight: 700;
    line-height: 1;
  }
  /* drawn, not text: it is no part of the name of the button around it */
  .avatar[data-initial]::before {
    content: attr(data-initial);
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
  }
</style>
