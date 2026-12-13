// Import runs here so unzipping, JSON parsing and validation never block the page (ARCHITECTURE §9).
import { isLive } from '../db/schema';
import { commitBackup, IMPORT_LOCK, ImportError, readBackup, type Staged } from './import';

export type BackupRequest =
  { type: 'read'; file: File } | { type: 'commit'; mode: 'merge' | 'replace' };
export type BackupResponse =
  | { type: 'progress'; done: number; total: number }
  | { type: 'read'; trips: number; photos: number; regions: number; exportedAt: number }
  | { type: 'done'; trips: number; photos: number; regions: number }
  | { type: 'error'; code: string };

let staged: Staged | undefined;
let unlock: (() => void) | undefined;

/**
 * importStaging is shared by all tabs: hold a Web Lock from read to commit so only one import uses it.
 * The lock goes away by itself if this worker is terminated (cancel, tab closed).
 */
function lock(): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true); // shortcut: no Web Locks (old Safari): unguarded
  return new Promise((resolve) => {
    void navigator.locks.request(IMPORT_LOCK, { ifAvailable: true }, (l) => {
      resolve(!!l);
      return l ? new Promise<void>((release) => (unlock = release)) : undefined;
    });
  });
}
const release = () => {
  unlock?.();
  unlock = undefined;
};
const post = (m: BackupResponse) => self.postMessage(m);
const fail = (e: unknown) => {
  if (!(e instanceof ImportError)) console.error(e);
  post({ type: 'error', code: e instanceof ImportError ? e.code : 'failed' });
};

self.onmessage = async ({ data }: MessageEvent<BackupRequest>) => {
  if (data.type === 'read') {
    if (!(await lock())) return fail(new ImportError('busy'));
    try {
      staged = await readBackup(data.file, {
        onProgress: (done, total) => post({ type: 'progress', done, total }),
      });
      const live = (rows: object[]) => rows.filter(isLive).length;
      post({
        type: 'read',
        trips: live(staged.trips),
        photos: live(staged.photos),
        regions: live(staged.regions),
        exportedAt: staged.exportedAt,
      });
    } catch (e) {
      release();
      fail(e);
    }
  } else if (data.type === 'commit' && staged) {
    try {
      post({ type: 'done', ...(await commitBackup(staged, data.mode)) });
    } catch (e) {
      fail(e);
    } finally {
      staged = undefined;
      release();
    }
  }
};
