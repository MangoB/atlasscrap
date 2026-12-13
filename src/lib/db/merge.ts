export interface Rec {
  updatedAt: number;
  deleted?: true;
}

/**
 * Merge one table by primary key. Rules:
 * - key only on one side: keep it (a tombstone is kept too, so it keeps winning on later merges)
 * - both sides: higher updatedAt wins
 * - tie: tombstone wins (delete is the safer intent), else keep local (no needless write)
 * Returns only the records that must be written locally.
 */
export function mergeTable<T extends Rec>(local: T[], incoming: T[], key: (r: T) => string): T[] {
  const byKey = new Map(local.map((r) => [key(r), r]));
  const writes: T[] = [];
  for (const inc of incoming) {
    if (typeof inc.updatedAt !== 'number' || !Number.isFinite(inc.updatedAt))
      throw new Error(`bad updatedAt for ${key(inc)}`);
    const loc = byKey.get(key(inc));
    if (
      !loc ||
      inc.updatedAt > loc.updatedAt ||
      (inc.updatedAt === loc.updatedAt && inc.deleted && !loc.deleted)
    ) {
      writes.push(inc);
      byKey.set(key(inc), inc); // a later duplicate in the same import competes with this one
    }
  }
  return writes;
}
