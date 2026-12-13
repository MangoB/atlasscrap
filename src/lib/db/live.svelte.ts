import { liveQuery } from 'dexie';

/** .svelte.ts helper: call during component init. Deps read inside `querier` are NOT tracked by Svelte
 *  (Dexie runs it async), so pass reactive inputs through `deps` (read inside the $effect). */
export function live<T>(deps: () => unknown, querier: () => T | Promise<T>) {
  let current = $state<T | undefined>();
  let error = $state<unknown>();
  $effect(() => {
    deps();
    current = undefined; // never show the previous query's rows for new inputs
    const sub = liveQuery(querier).subscribe({
      next: (v) => {
        current = v;
        error = undefined;
      },
      error: (e) => (error = e),
    });
    return () => sub.unsubscribe();
  });
  return {
    get current() {
      return current;
    },
    get error() {
      return error;
    },
  };
}
