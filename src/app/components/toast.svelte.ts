export interface Toast {
  id: number;
  key?: string; // a new toast with the same key replaces the old one (no stacking)
  message: string;
  action?: { label: string; run: () => unknown };
}

export const toasts = $state<{ list: Toast[]; paused: boolean }>({ list: [], paused: false });
let nextId = 0;
// eslint-disable-next-line svelte/prefer-svelte-reactivity -- timer bookkeeping, not rendered
const timers = new Map<
  number,
  { left: number; started: number; handle?: ReturnType<typeof setTimeout> }
>();

function start(id: number) {
  const t = timers.get(id);
  if (!t || toasts.paused) return;
  t.started = Date.now();
  t.handle = setTimeout(() => dismissToast(id), t.left);
}

/** Shows a message for `ms` (8 s by default); the time stops while the pointer or focus is on a toast. */
export function showToast(message: string, action?: Toast['action'], ms = 8000, key?: string) {
  if (key) toasts.list.filter((t) => t.key === key).forEach((t) => dismissToast(t.id));
  const id = nextId++;
  toasts.list = [...toasts.list, { id, key, message, action }];
  timers.set(id, { left: ms, started: Date.now() });
  start(id);
}

export function dismissToast(id: number) {
  clearTimeout(timers.get(id)?.handle);
  timers.delete(id);
  toasts.list = toasts.list.filter((t) => t.id !== id);
}

/** WCAG 2.2.1: reading or reaching the Undo button must not race the timer. */
export function pauseToasts(paused: boolean) {
  if (paused === toasts.paused) return;
  toasts.paused = paused;
  for (const [id, t] of timers) {
    if (paused) {
      clearTimeout(t.handle);
      t.left -= Date.now() - t.started;
    } else start(id);
  }
}
