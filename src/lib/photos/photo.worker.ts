import { PhotoError, processPhoto } from './process';

export type WorkerRequest = { id: number; file: File };
export type WorkerResponse =
  | { id: number; ok: true; photo: Awaited<ReturnType<typeof processPhoto>> }
  | { id: number; ok: false; code: string };

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  let response: WorkerResponse;
  try {
    response = { id: data.id, ok: true, photo: await processPhoto(data.file) };
  } catch (e) {
    response = { id: data.id, ok: false, code: e instanceof PhotoError ? e.code : 'unreadable' };
  }
  self.postMessage(response);
};
