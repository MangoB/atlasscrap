// Stamp-book badges (docs/PHASE3.md §3.2): each is a pure function of local data, worked out
// again on every change. Nothing about them is stored except which ones the user has already
// been told about (device settings), so delete, merge and import stay consistent.
import type { RegionRow, RegionState, Trip } from '../db/schema';
import { isLive } from '../db/schema';
import { earliest, parsePartial } from '../dates';
import { isKnownRegion } from '../geo/regions';
import { countCountry, countWorld, isBeen, type StatusIndex } from './status';

export interface BadgeData {
  index: StatusIndex;
  rows: readonly RegionRow[];
  trips: readonly Trip[];
  photos: number; // live photos
  masks: number; // regions with a photo on the map
  backedUp: boolean;
}

export type BadgeId =
  | 'globetrotter'
  | 'siam'
  | 'dragon'
  | 'storyteller'
  | 'shutterbug'
  | 'squad'
  | 'secondHome'
  | 'dreamer'
  | 'dreamCome'
  | 'regular'
  | 'multiStop'
  | 'longHaul'
  | 'goldenYear'
  | 'mapArtist'
  | 'safetyFirst'
  | 'rideOrDie';

export interface BadgeDef {
  id: BadgeId;
  icon: string; // lucide icon name, mapped in the UI
  /** Bronze / silver / gold thresholds; one value = a single-level badge. */
  steps: number[];
  value(d: BadgeData): number;
  secret?: boolean;
}

export interface BadgeState {
  id: BadgeId;
  /** 0 = not yet; 1..steps.length. For a tiered badge 3 = gold (the trophy). */
  tier: number;
  max: number;
  value: number;
  /** Next threshold, or null at the top. */
  next: number | null;
  steps: number[];
  secret: boolean;
}

const live = (rows: readonly RegionRow[]) => rows.filter((r): r is RegionState => isLive(r));
const DAY = 86_400_000;

/** Days a trip lasted, counting both ends; null unless both dates are full days. */
export function tripDays(t: Pick<Trip, 'startDate' | 'endDate'>): number | null {
  const a = parsePartial(t.startDate);
  const b = t.endDate ? parsePartial(t.endDate) : undefined;
  if (!a?.day || !b?.day) return null;
  return (Date.parse(earliest(t.endDate!)) - Date.parse(earliest(t.startDate))) / DAY + 1;
}

const maxBy = <T>(items: readonly T[], key: (x: T) => string | string[]) => {
  const n = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    for (const x of Array.isArray(k) ? k : [k]) n.set(x, (n.get(x) ?? 0) + 1);
  }
  return Math.max(0, ...n.values());
};

export const BADGES: BadgeDef[] = [
  {
    id: 'globetrotter',
    icon: 'plane',
    steps: [1, 10, 30],
    value: (d) => countWorld(d.index).countries,
  },
  {
    id: 'siam',
    icon: 'landmark',
    steps: [10, 39, 77],
    value: (d) => countCountry(d.index, 'THA').been,
  },
  {
    id: 'dragon',
    icon: 'mountain',
    steps: [3, 10, 31],
    value: (d) => countCountry(d.index, 'CHN').been,
  },
  { id: 'storyteller', icon: 'book-open', steps: [1, 10, 30], value: (d) => d.trips.length },
  { id: 'shutterbug', icon: 'camera', steps: [10, 100, 500], value: (d) => d.photos },
  {
    id: 'squad',
    icon: 'users',
    steps: [3, 10, 25],
    value: (d) => d.trips.filter((t) => t.companions.length > 0).length,
  },
  {
    id: 'secondHome',
    icon: 'house',
    steps: [1],
    value: (d) =>
      live(d.rows).filter((r) => r.status === 'lived' && isKnownRegion(r.regionId)).length,
  },
  {
    id: 'dreamer',
    icon: 'heart',
    steps: [10],
    value: (d) =>
      live(d.rows).filter((r) => r.status === 'want' && isKnownRegion(r.regionId)).length,
  },
  {
    id: 'dreamCome',
    icon: 'sparkles',
    steps: [1],
    // a trip turned a "want to go" into "visited"
    value: (d) =>
      live(d.rows).filter(
        (r) => r.autoFrom === 'want' && isBeen(r.status) && isKnownRegion(r.regionId),
      ).length,
  },
  {
    id: 'regular',
    icon: 'repeat',
    steps: [3],
    value: (d) => maxBy(d.trips, (t) => [...new Set(t.regionIds)]),
  },
  {
    id: 'multiStop',
    icon: 'route',
    steps: [5],
    value: (d) => Math.max(0, ...d.trips.map((t) => new Set(t.regionIds).size)),
  },
  {
    id: 'longHaul',
    icon: 'luggage',
    steps: [7],
    value: (d) => Math.max(0, ...d.trips.map((t) => tripDays(t) ?? 0)),
  },
  {
    id: 'goldenYear',
    icon: 'calendar-heart',
    steps: [5],
    value: (d) => maxBy(d.trips, (t) => String(t.year)),
  },
  { id: 'mapArtist', icon: 'image', steps: [10], value: (d) => d.masks },
  { id: 'safetyFirst', icon: 'shield-check', steps: [1], value: (d) => (d.backedUp ? 1 : 0) },
  {
    id: 'rideOrDie',
    icon: 'handshake',
    steps: [5],
    secret: true,
    value: (d) => maxBy(d.trips, (t) => t.companions.map((c) => c.toLocaleLowerCase())),
  },
];

export function evaluateBadges(d: BadgeData): BadgeState[] {
  return BADGES.map((b) => {
    const value = b.value(d);
    const tier = b.steps.filter((s) => value >= s).length;
    return {
      id: b.id,
      tier,
      max: b.steps.length,
      value,
      next: b.steps[tier] ?? null,
      steps: b.steps,
      secret: !!b.secret,
    };
  });
}

/** Badges whose tier went up compared with what the user was already told about. */
export const newlyEarned = (now: readonly BadgeState[], seen: Readonly<Record<string, number>>) =>
  now.filter((b) => b.tier > (seen[b.id] ?? 0));

export interface Seen {
  seenAt: number;
  tiers: Record<string, number>;
  /** When each tier was reached on this device, by tierKey; unknown for an import or before Dec 2026. */
  at?: Record<string, number>;
  /** A stamp was announced and the stamp book has not been opened since (the dot on Stats). */
  unseen?: boolean;
}

export const tierKey = (id: string, tier: number) => `${id}.${tier}`;

/**
 * What the watcher does with a new snapshot: which badges to announce and what to store. Silent on
 * the first run on a device and when data was imported since the last look; either way the new
 * tiers are recorded so they are not announced later. undefined = nothing to do.
 */
export function decideBadges(
  list: readonly BadgeState[],
  seen: Seen | undefined,
  importedAt: number,
  now: number,
): { announce: BadgeState[]; save: Seen } | undefined {
  const quiet = !seen || importedAt > seen.seenAt;
  const tiers = { ...(seen?.tiers ?? {}) };
  const fresh = newlyEarned(list, tiers);
  if (!quiet && !fresh.length) return undefined;
  const announce = quiet ? [] : fresh;
  const at = { ...(seen?.at ?? {}) };
  for (const b of announce)
    for (let n = (tiers[b.id] ?? 0) + 1; n <= b.tier; n++) at[tierKey(b.id, n)] = now;
  for (const b of fresh) tiers[b.id] = b.tier;
  const unseen = !!seen?.unseen || announce.length > 0;
  return { announce, save: { seenAt: now, tiers, at, unseen } };
}
