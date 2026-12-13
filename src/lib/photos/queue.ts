import type { WorkerRequest, WorkerResponse } from './photo.worker';
import type { ProcessedPhoto, PhotoErrorCode } from './process';

const CONCURRENCY = 2; // measured: 2 parallel 12MP decodes stay under ~300 MB extra memory
const TIMEOUT_MS = 60_000;

type Result =
  | { ok: true; photo: ProcessedPhoto }
  | { ok: false; code: PhotoErrorCode | 'timeout' | 'cancelled' };

/** Processes photos in a pool of workers, at most CONCURRENCY at a time, in submission order. */
export function createPhotoQueue() {
  const idle: Worker[] = [];
  const all = new Set<Worker>();
  const waiting: Array<() => void> = [];
  let busy = 0;
  let nextId = 0;
  let disposed = false;
  const inflight = new Set<() => void>(); // cancels for running jobs

  function spawn() {
    const w = new Worker(new URL('./photo.worker.ts', import.meta.url), { type: 'module' });
    all.add(w);
    return w;
  }

  function kill(worker: Worker) {
    worker.terminate();
    all.delete(worker);
  }

  async function slot(): Promise<Worker | null> {
    if (busy >= CONCURRENCY) await new Promise<void>((resolve) => waiting.push(resolve));
    if (disposed) return null;
    busy++;
    return idle.pop() ?? spawn();
  }

  function release(worker: Worker | null) {
    if (worker && disposed) kill(worker);
    else if (worker) idle.push(worker);
    busy--;
    waiting.shift()?.();
  }

  async function process(file: File): Promise<Result> {
    const got = await slot();
    if (!got) return { ok: false, code: 'cancelled' };
    const worker = got;
    const id = nextId++;
    return new Promise<Result>((resolve) => {
      const timer = setTimeout(() => {
        kill(worker); // a stuck decode must not block the queue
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
        kill(worker);
        cleanup(null);
        resolve({ ok: false, code: 'unreadable' });
      };
      const cancel = () => {
        cleanup(null);
        resolve({ ok: false, code: 'cancelled' });
      };
      inflight.add(cancel);
      function cleanup(back: Worker | null) {
        inflight.delete(cancel);
        clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        worker.removeEventListener('messageerror', onError);
        release(back);
      }
      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.addEventListener('messageerror', onError);
      worker.postMessage({ id, file } satisfies WorkerRequest);
    });
  }

  /** Stops every worker, including busy ones; queued and later calls resolve as cancelled. */
  function dispose() {
    disposed = true;
    idle.length = 0;
    all.forEach(kill);
    inflight.forEach((cancel) => cancel());
    waiting.splice(0).forEach((wake) => wake());
  }

  return { process, dispose };
}
