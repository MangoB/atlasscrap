import type { BackupRequest, BackupResponse } from '../../lib/backup/backup.worker';
import { discardStaged } from '../../lib/backup/import';

type Summary = Extract<BackupResponse, { type: 'read' }>;
type Done = Extract<BackupResponse, { type: 'done' }>;

/** One import: read() validates and stages, then commit() or cancel(). Cancel stops the worker at once. */
export function createImporter(onProgress: (done: number, total: number) => void) {
  const worker = new Worker(new URL('../../lib/backup/backup.worker.ts', import.meta.url), {
    type: 'module',
  });
  let settle: ((m: BackupResponse) => void) | undefined;
  worker.onmessage = ({ data }: MessageEvent<BackupResponse>) => {
    if (data.type === 'progress') onProgress(data.done, data.total);
    else settle?.(data);
  };
  worker.onerror = () => settle?.({ type: 'error', code: 'failed' });

  const ask = <T>(req: BackupRequest) =>
    new Promise<T>((resolve, reject) => {
      settle = (m) => (m.type === 'error' ? reject(new Error(m.code)) : resolve(m as T));
      worker.postMessage(req);
    });

  return {
    read: (file: File) => ask<Summary>({ type: 'read', file }),
    commit: async (mode: 'merge' | 'replace') => {
      try {
        return await ask<Done>({ type: 'commit', mode });
      } finally {
        worker.terminate();
      }
    },
    /** Stops the worker; staging is left to the next import (or the settings page) to clear. */
    dispose: () => worker.terminate(),
    cancel: async () => {
      worker.terminate();
      settle?.({ type: 'error', code: 'cancelled' });
      await discardStaged({ wait: true }).catch(() => {});
    },
  };
}
