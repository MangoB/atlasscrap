// Object URLs for stored photo blobs, shared and reference-counted: revoked when the last user lets go (R6).
import { db as defaultDb, type Variant } from '../db/schema';

const cache = new Map<string, { url: string; users: number }>();
const key = (id: string, variant: Variant) => `${id}/${variant}`;

/** Resolves to an object URL for the blob, or null if it is not stored. Pair with release(). */
export async function acquire(
  id: string,
  variant: Variant,
  db = defaultDb,
): Promise<string | null> {
  const k = key(id, variant);
  const hit = cache.get(k);
  if (hit) {
    hit.users++;
    return hit.url;
  }
  const row = await db.photoBlobs.get([id, variant]);
  if (!row) return null;
  const raced = cache.get(k); // another acquire finished during the read
  if (raced) {
    raced.users++;
    return raced.url;
  }
  const url = URL.createObjectURL(row.blob);
  cache.set(k, { url, users: 1 });
  return url;
}

export function release(id: string, variant: Variant) {
  const k = key(id, variant);
  const hit = cache.get(k);
  if (!hit || --hit.users > 0) return;
  // later, not now: a re-render releases and re-acquires at once, and should keep the decoded image
  setTimeout(() => {
    if (hit.users > 0 || cache.get(k) !== hit) return;
    URL.revokeObjectURL(hit.url);
    cache.delete(k);
  });
}

/** Number of live URLs (for tests). */
export const cachedUrls = () => cache.size;
