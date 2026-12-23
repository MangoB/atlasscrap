import { liveQuery } from 'dexie';
import { avatarBytes, avatarType, companionKey, defaultColor } from '../../lib/companions';
import { db, type CompanionColor } from '../../lib/db/schema';
import { pruneCompanions } from '../../lib/db/services';

export interface Look {
  color: CompanionColor;
  avatar?: string; // as stored
  url?: string; // to show it: the page's CSP allows blob: images, not data:
}

let looks = $state.raw<ReadonlyMap<string, Look>>(new Map());

/** The companion whose look is being edited; the dialog (App.svelte) opens over any page. */
export const editing = $state<{ name: string | null }>({ name: null });

if (typeof indexedDB !== 'undefined') {
  pruneCompanions().catch(() => {});
  liveQuery(() => db.companions.toArray()).subscribe({
    next: (rows) => {
      const old = looks;
      looks = new Map(
        rows.map(({ key, color, avatar }) => {
          const had = old.get(key);
          if (!avatar) return [key, { color }];
          const url = had?.avatar === avatar ? had.url : urlOf(avatar);
          return [key, { color, avatar, url }];
        }),
      );
      for (const [key, { url }] of old)
        if (url && looks.get(key)?.url !== url) URL.revokeObjectURL(url);
    },
    error: () => {}, // names keep their own colour and first letter
  });
}

function urlOf(avatar: string) {
  const bytes = avatarBytes(avatar);
  return bytes ? URL.createObjectURL(new Blob([bytes], { type: avatarType(bytes) })) : undefined;
}

export function lookOf(name: string): Look {
  const key = companionKey(name);
  return looks.get(key) ?? { color: defaultColor(key) };
}
