// Stamp-book badges for the whole app: worked out from the database on every change, with one
// toast per new badge (or tier). Only what the user was already told about is stored
// (device settings, not in backups).
import { liveQuery } from 'dexie';
import { DATA_IMPORTED_KEY, LAST_BACKUP_KEY } from '../lib/backup/reminder';
import { db, isLive, type Photo, type RegionState, type Trip } from '../lib/db/schema';
import { t } from '../lib/i18n/index.svelte';
import { decideBadges, evaluateBadges, type BadgeState, type Seen } from '../lib/stats/badges';
import { indexStatuses } from '../lib/stats/status';
import { showToast } from './components/toast.svelte';
import { navigate } from './router.svelte';

export const SEEN_KEY = 'badgesSeen'; // { seenAt, tiers: { [id]: tier } }

export const badges = $state<{
  list: BadgeState[] | undefined;
  unseen: boolean;
  at: Record<string, number>; // when each tier was earned (tierKey), where known
}>({ list: undefined, unseen: false, at: {} });
let known: Seen | undefined;

/** The stamp book was opened: the dot on Stats goes away. */
export function markBookSeen() {
  badges.unseen = false;
  // read and write together: another tab may have stored newer tiers than this tab knows
  db.transaction('rw', db.settings, async () => {
    const s = (await db.settings.get(SEEN_KEY))?.value as Seen | undefined;
    if (s?.unseen) await db.settings.put({ key: SEEN_KEY, value: { ...s, unseen: false } });
  }).catch(() => {});
}

async function snapshot() {
  const [rows, trips, photos, backup, imported, seen] = await Promise.all([
    db.regions.toArray(),
    db.trips.toArray(),
    db.photos.toArray(),
    db.settings.get(LAST_BACKUP_KEY),
    db.settings.get(DATA_IMPORTED_KEY),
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
    'cheer', // one cheer at a time: replaces a rank-up toast from the same mark
  );
}

let started = false;

/** Starts watching once (App). The first run and runs right after an import stay silent. */
export function watchBadges() {
  if (started || typeof indexedDB === 'undefined') return;
  started = true;
  liveQuery(snapshot).subscribe({
    next: ({ list, seen, importedAt }) => {
      badges.list = list;
      known = seen ?? known; // re-read each time: another tab may have announced it already
      const step = decideBadges(list, known, importedAt, Date.now());
      badges.unseen = !!(step?.save ?? known)?.unseen;
      badges.at = (step?.save ?? known)?.at ?? {};
      if (!step) return;
      if (step.announce.length) announce(step.announce);
      known = step.save;
      db.settings.put({ key: SEEN_KEY, value: known }).catch(() => {});
    },
    error: () => {}, // badges are a bonus: the app works without them
  });
}
