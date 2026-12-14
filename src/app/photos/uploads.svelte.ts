// Upload queue for the whole app: it keeps running when the user leaves the trip page (AC-P1).
import { addPhoto, DuplicateError, PhotoLimitError, TripGoneError } from '../../lib/db/services';
import type { ProcessedPhoto } from '../../lib/photos/process';
import { createPhotoQueue } from '../../lib/photos/queue';

export type UploadError =
  | 'too-large'
  | 'unsupported'
  | 'unreadable'
  | 'heic-failed'
  | 'timeout'
  | 'cancelled'
  | 'quota'
  | 'limit'
  | 'save-failed';

export interface Upload {
  key: number;
  tripId: string;
  name: string; // shown while uploading only, never stored
  state: 'queued' | 'working' | 'failed' | 'duplicate';
  error?: UploadError;
}

const CONCURRENCY = 2;

export const uploads = $state<{
  items: Upload[];
  paused: boolean;
  usage?: StorageEstimate;
  saved: Record<string, number>; // per trip, since its current batch started (for the summary)
}>({
  items: [],
  paused: false,
  saved: {},
});

// files and results stay out of $state: no proxies around Blobs, nothing renders them
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const files = new Map<number, File>();
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const results = new Map<number, ProcessedPhoto>();
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const forced = new Set<number>(); // "add anyway" pressed
let queue: ReturnType<typeof createPhotoQueue> | null = null;
let running = 0;
let nextKey = 0;
let lastDone: Promise<void> = Promise.resolve(); // runs save in the order files were picked

const find = (key: number) => uploads.items.find((u) => u.key === key);

export function addFiles(tripId: string, list: Iterable<File>) {
  if (!uploads.items.some((u) => u.tripId === tripId)) uploads.saved[tripId] = 0; // a new batch
  for (const file of list) {
    const key = nextKey++;
    files.set(key, file);
    uploads.items.push({ key, tripId, name: file.name, state: 'queued' });
  }
  pump();
}

function pump() {
  while (!uploads.paused && running < CONCURRENCY) {
    const next = uploads.items.find((u) => u.state === 'queued');
    if (!next) break;
    void run(next.key);
  }
  if (running === 0 && !uploads.items.some((u) => u.state === 'queued')) {
    queue?.dispose(); // frees the workers (and libheif's memory) until the next upload
    queue = null;
  }
}

async function run(key: number) {
  const item = find(key);
  const file = files.get(key);
  if (!item || !file) return;
  item.state = 'working';
  running++;
  const before = lastDone;
  let done!: () => void;
  lastDone = new Promise((r) => (done = r));
  try {
    queue ??= createPhotoQueue();
    const r = await queue.process(file);
    await before; // processing runs in parallel, saving keeps the picked order (photo order)
    if (!find(key)) return; // removed meanwhile
    if (!r.ok) return fail(key, r.code);
    results.set(key, r.photo);
    await save(key);
  } catch {
    fail(key, 'save-failed');
  } finally {
    done();
    running--;
    pump();
  }
}

const isQuota = (e: unknown) =>
  e instanceof Error &&
  (e.name === 'QuotaExceededError' ||
    (e as { inner?: Error }).inner?.name === 'QuotaExceededError');

async function save(key: number) {
  const item = find(key);
  const photo = results.get(key);
  if (!item || !photo) return;
  try {
    await addPhoto(item.tripId, photo, { allowDuplicate: forced.has(key) });
    uploads.saved[item.tripId] = (uploads.saved[item.tripId] ?? 0) + 1;
    drop(key);
  } catch (e) {
    if (e instanceof DuplicateError) {
      item.state = 'duplicate';
      return;
    }
    if (e instanceof TripGoneError) return forgetTrip(item.tripId);
    if (isQuota(e)) {
      // stop the queue; what is saved stays (AC-P6)
      uploads.paused = true;
      uploads.usage = await navigator.storage?.estimate?.().catch(() => undefined);
      return fail(key, 'quota');
    }
    fail(key, e instanceof PhotoLimitError ? 'limit' : 'save-failed');
  }
}

function fail(key: number, error: UploadError) {
  const item = find(key);
  if (!item) return;
  item.state = 'failed';
  item.error = error;
}

function drop(key: number) {
  files.delete(key);
  results.delete(key);
  forced.delete(key);
  uploads.items = uploads.items.filter((u) => u.key !== key);
}

/** The trip was deleted: its uploads (and their processed blobs) go too. */
export function forgetTrip(tripId: string) {
  for (const u of uploads.items) if (u.tripId === tripId) drop(u.key);
  delete uploads.saved[tripId];
}

/** Retries a failed upload (a processed photo is only saved again, not re-encoded). */
export async function retry(key: number) {
  const item = find(key);
  if (!item || item.state !== 'failed') return;
  item.error = undefined;
  if (!results.has(key)) {
    item.state = 'queued';
    return pump();
  }
  item.state = 'working';
  running++;
  try {
    await save(key);
  } finally {
    running--;
    pump();
  }
}

/** Saves a photo that was held back as a duplicate (AC-P3 "add anyway"). */
export async function addAnyway(key: number) {
  const item = find(key);
  if (!item || item.state !== 'duplicate') return;
  forced.add(key);
  item.state = 'failed'; // retry() saves the kept result
  await retry(key);
}

export const remove = (key: number) => drop(key);

/** Continues after the user freed space. */
export function resume() {
  uploads.paused = false;
  uploads.usage = undefined;
  for (const u of uploads.items) if (u.state === 'failed' && u.error === 'quota') void retry(u.key);
  pump();
}

export const pending = () =>
  uploads.items.some((u) => u.state === 'queued' || u.state === 'working');

// closing the tab loses unsaved photos: let the browser ask first
addEventListener('beforeunload', (e) => {
  if (!pending()) return;
  e.preventDefault();
  e.returnValue = ''; // Safari still needs this
});
