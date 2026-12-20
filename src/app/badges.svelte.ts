// Stamp-book badges for the whole app: worked out from the database on every change, with one
// toast per new badge (or tier). Only what the user was already told about is stored
// (device settings, not in backups).
import { liveQuery } from 'dexie';
import { LAST_BACKUP_KEY, LAST_IMPORT_KEY } from '../lib/backup/reminder';
import { db, isLive, type Photo, type RegionState, type Trip } from '../lib/db/schema';
import { t } from '../lib/i18n/index.svelte';
import { evaluateBadges, newlyEarned, type BadgeState } from '../lib/stats/badges';
import { indexStatuses } from '../lib/stats/status';
import { showToast } from './components/toast.svelte';
import { navigate } from './router.svelte';

export const SEEN_KEY = 'badgesSeen'; // { seenAt, tiers: { [id]: tier } }

interface Seen {
  seenAt: number;
  tiers: Record<string, number>;
}

export const badges = $state<{ list: BadgeState[] | undefined }>({ list: undefined });

async function snapshot() {
  const [rows, trips, photos, backup, imported, seen] = await Promise.all([
    db.regions.toArray(),
    db.trips.toArray(),
    db.photos.toArray(),
    db.settings.get(LAST_BACKUP_KEY),
    db.settings.get(LAST_IMPORT_KEY),
    db.settings.get(SEEN_KEY),
  ]);
  const live = trips.filter((x): x is Trip => isLive<Trip>(x));
  const list = evaluateBadges({
    index: indexStatuses(rows),
    rows,
    trips: live,
    photos: photos.filter((p) => isLive<Photo>(p)).length,
    masks: rows.filter((r) => isLive<RegionState>(r) && r.mask).length,
    backedUp: backup?.value !== undefined,
  });
  return {
    list,
    seen: seen?.value as Seen | undefined,
    importedAt: (imported?.value as number | undefined) ?? 0,
  };
}

const nameOf = (b: BadgeState) => t(`badge.${b.id}.name` as Parameters<typeof t>[0]);

function announce(fresh: BadgeState[]) {
  const [first] = fresh;
  const message =
    fresh.length > 1
      ? t('badge.toastMore', { n: fresh.length, name: nameOf(first) })
      : first.max > 1
        ? t('badge.toastTier', {
            name: nameOf(first),
            tier: t(`badge.tier.${first.tier}` as Parameters<typeof t>[0]),
          })
        : t('badge.toast', { name: nameOf(first) });
  showToast(
    message,
    { label: t('badge.open'), run: () => navigate('#/stats?tab=book') },
    8000,
    'badge',
  );
}

let started = false;

/** Starts watching once (App). The first run and runs right after an import stay silent. */
export function watchBadges() {
  if (started || typeof indexedDB === 'undefined') return;
  started = true;
  let known: Seen | undefined;
  liveQuery(snapshot).subscribe({
    next: ({ list, seen, importedAt }) => {
      badges.list = list;
      known ??= seen;
      // first run on this device: what is already there was earned before, so no toasts
      const quiet = !known || importedAt > known.seenAt; // or data was just imported
      const tiers = { ...(known?.tiers ?? {}) };
      const fresh = newlyEarned(list, tiers);
      if (known && !fresh.length) return;
      for (const b of fresh) tiers[b.id] = b.tier;
      if (!quiet && fresh.length) announce(fresh);
      known = { seenAt: Date.now(), tiers };
      db.settings.put({ key: SEEN_KEY, value: known }).catch(() => {});
    },
    error: () => {}, // badges are a bonus: the app works without them
  });
}
