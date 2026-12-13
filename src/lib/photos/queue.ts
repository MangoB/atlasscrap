import type { WorkerRequest, WorkerResponse } from './photo.worker';
import type { ProcessedPhoto, PhotoErrorCode } from './process';

const CONCURRENCY = 2; // measured: 2 parallel 12MP decodes stay under ~300 MB extra memory
const TIMEOUT_MS = 60_000;

type Result = { ok: true; photo: ProcessedPhoto } | { ok: false; code: PhotoErrorCode | 'timeout' };

/** Processes photos in a pool of workers, at most CONCURRENCY at a time, in submission order. */
export function createPhotoQueue() {
  const idle: Worker[] = [];
  const waiting: Array<() => void> = [];
  let busy = 0;
  let nextId = 0;

  function spawn() {
    return new Worker(new URL('./photo.worker.ts', import.meta.url), { type: 'module' });
  }

  async function slot(): Promise<Worker> {
    if (busy >= CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
    busy++;
    return idle.pop() ?? spawn();
  }

  function release(worker: Worker | null) {
    if (worker) idle.push(worker);
    busy--;
    waiting.shift()?.();
  }

  async function process(file: File): Promise<Result> {
    const worker = await slot();
    const id = nextId++;
    return new Promise<Result>((resolve) => {
      const timer = setTimeout(() => {
        worker.terminate(); // a stuck decode must not block the queue
        cleanup(null);
        resolve({ ok: false, code: 'timeout' });
      }, TIMEOUT_MS);
      const onMessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.id !== id) return;
        cleanup(worker);
        resolve(
          data.ok
            ? { ok: true, photo: data.photo }
            : { ok: false, code: data.code as PhotoErrorCode },
        );
      };
      const onError = () => {
        worker.terminate();
        cleanup(null);
        resolve({ ok: false, code: 'unreadable' });
      };
      function cleanup(back: Worker | null) {
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        release(back);
      }
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.postMessage({ id, file } satisfies WorkerRequest);
    });
  }

  function dispose() {
    idle.splice(0).forEach((w) => w.terminate());
  }

  return { process, dispose };
}
