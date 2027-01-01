<script lang="ts">
  import { countryEntry, loadLevel, WORLD_FILE } from '../../lib/geo/load';
  import { parentOf } from '../../lib/geo/regions';
  import { fitShape } from '../../lib/mask/shape';

  /** The outline of one place, drawn alone. Decoration: its name stands below it. */
  let { id }: { id: string } = $props();
  let d = $state('');
  $effect(() => {
    const entry = countryEntry(parentOf(id));
    let stale = false;
    loadLevel(entry?.file ?? WORLD_FILE).then(
      (level) => {
        const f = level.features.find((x) => x.properties.id === id);
        if (f && !stale) d = fitShape(entry, f, 100, 6).d;
      },
      () => {}, // the name is still there
    );
    return () => (stale = true);
  });
</script>

<svg viewBox="0 0 100 100" aria-hidden="true">
  <path class="shade" {d} transform="translate(3 3)" />
  <path class="land" {d} />
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
    min-height: 0;
  }
  path {
    stroke: var(--ink);
    stroke-width: 1.5;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
  .shade {
    fill: var(--ink);
  }
  .land {
    fill: var(--map-visited);
  }
</style>
