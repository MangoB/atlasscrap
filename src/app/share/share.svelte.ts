// The share editor opens over any page (stats header, passport card) and has no route of its own.
export const share = $state<{ open: boolean; level: string | null }>({ open: false, level: null });

/** level: the map to start with (null = world, or 'THA' / 'CHN'). */
export function openShare(level: string | null = null) {
  share.level = level;
  share.open = true;
}
