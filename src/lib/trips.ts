import { earliest } from './dates';

export const LIMITS = {
  title: 200,
  note: 20_000,
  caption: 2_000,
  companions: 50,
  companion: 80,
  regions: 500,
} as const;

/** Trims, drops empties, merges case-insensitive duplicates (first spelling wins), caps count and length. */
export function normalizeCompanions(names: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    // cut by code points so an emoji is never split
    const name = Array.from(raw.trim().replace(/\s+/g, ' '))
      .slice(0, LIMITS.companion)
      .join('')
      .trim();
    const key = name.toLocaleLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length === LIMITS.companions) break;
  }
  return out;
}

/** Splits typed text on commas (Enter adds the rest), e.g. "Mai, Ploy" → ['Mai', 'Ploy']. */
export const splitCompanions = (text: string) => text.split(/[,，]/);

interface Sortable {
  startDate: string;
  createdAt: number;
}

/** Newest first; a missing month/day counts as the earliest day; ties by newest createdAt. */
export function compareTrips(a: Sortable, b: Sortable): number {
  const da = earliest(a.startDate);
  const db = earliest(b.startDate);
  if (da !== db) return da < db ? 1 : -1;
  return b.createdAt - a.createdAt;
}

/** Title shown when the user left it empty: "เชียงใหม่, ลำปาง · 2562". */
export function defaultTitle(regionNames: readonly string[], year: number, max = 3): string {
  const shown = regionNames.slice(0, max).join(', ');
  const more = regionNames.length > max ? ` +${regionNames.length - max}` : '';
  return `${shown}${more} · ${year}`;
}
