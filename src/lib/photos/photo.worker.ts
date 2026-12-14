import { PhotoError, processPhoto } from './process';

export type WorkerRequest = { id: number; file: File };
export type WorkerResponse =
  | { id: number; ok: true; photo: Awaited<ReturnType<typeof processPhoto>> }
  | { id: number; ok: false; code: string };

// CSP blocks inside a worker (e.g. wasm) are not reported to the page; log them so they surface.
self.addEventListener('securitypolicyviolation', (e) =>
  console.error(`CSP violation in photo worker: ${e.violatedDirective} ${e.blockedURI}`),
);

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  let response: WorkerResponse;
  try {
    response = { id: data.id, ok: true, photo: await processPhoto(data.file) };
  } catch (e) {
    response = { id: data.id, ok: false, code: e instanceof PhotoError ? e.code : 'unreadable' };
  }
  self.postMessage(response);
};
