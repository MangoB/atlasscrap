export interface Toast {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
}

export const toasts = $state<{ list: Toast[] }>({ list: [] });
let nextId = 0;

/** Shows a message for `ms` (8 s by default, long enough to reach an Undo button). */
export function showToast(message: string, action?: Toast['action'], ms = 8000) {
  const id = nextId++;
  toasts.list = [...toasts.list, { id, message, action }];
  setTimeout(() => dismissToast(id), ms);
}

export function dismissToast(id: number) {
  toasts.list = toasts.list.filter((t) => t.id !== id);
}
