// Backups in the user's own Google Drive (Drive API v3). With the drive.file scope every call sees only
// files this app created.
import { DriveError } from './error';

const API = 'https://www.googleapis.com/drive/v3/files';
const ABOUT = 'https://www.googleapis.com/drive/v3/about';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
export const CHUNK = 8 * 1024 * 1024; // a multiple of 256 KiB, as resumable uploads require
export const KEEP = 5;
const TRIES = 4;

export interface DriveBackup {
  id: string;
  name: string;
  size: number;
  createdAt: number;
  /** which browser made it (a random id): each one keeps its own latest backups */
  install?: string;
}

interface Opts {
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const wait = (tries: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 500 * 2 ** tries);
    signal?.addEventListener('abort', () => resolve(), { once: true }); // the next request throws
  });

/** Undefined when the network fails; an abort by the user is thrown. */
async function request(url: string, init: RequestInit): Promise<Response | undefined> {
  init.signal?.throwIfAborted();
  try {
    return await fetch(url, init);
  } catch {
    init.signal?.throwIfAborted();
    return undefined;
  }
}

async function errorOf(res: Response): Promise<{ code: DriveError['code']; retry: boolean }> {
  const body = await res.json().catch(() => undefined);
  const reason: string = body?.error?.errors?.[0]?.reason ?? '';
  const details: { reason?: string }[] = body?.error?.details ?? [];
  if (res.status === 401) return { code: 'expired', retry: false };
  if (res.status === 404 || res.status === 410) return { code: 'gone', retry: false };
  if (reason === 'storageQuotaExceeded') return { code: 'full', retry: false };
  if (reason === 'accessNotConfigured' || details.some((d) => d.reason === 'SERVICE_DISABLED'))
    return { code: 'disabled', retry: false };
  if (reason === 'insufficientPermissions') return { code: 'denied', retry: false };
  return {
    code: 'failed',
    retry: res.status >= 500 || res.status === 429 || /ate.?Limit/.test(reason),
  };
}

/** Sends a request that is safe to repeat, again after network, server and rate errors. */
async function call(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  for (let tries = 1; ; tries++) {
    const res = await request(url, { ...init, headers: { ...init.headers, ...auth(token) } });
    if (res?.ok) return res;
    const { code, retry } = res ? await errorOf(res) : { code: 'offline' as const, retry: true };
    if (!retry || tries === TRIES) throw new DriveError(code);
    await wait(tries, init.signal);
  }
}

const json = (method: string, body: unknown, signal?: AbortSignal): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  signal,
});

async function list(token: string, kind: 'folder' | 'backup', signal?: AbortSignal) {
  const files: Record<string, unknown>[] = [];
  let page: string | undefined;
  do {
    const query = new URLSearchParams({
      q: `appProperties has { key='atlasscrap' and value='${kind}' } and trashed = false`,
      orderBy: 'createdTime desc',
      pageSize: '100',
      fields: 'nextPageToken,files(id,name,size,createdTime,appProperties)',
      ...(page ? { pageToken: page } : {}),
    });
    const body = await (await call(token, `${API}?${query}`, { signal })).json();
    files.push(...body.files);
    page = body.nextPageToken;
  } while (page);
  return files;
}

/** The email of the signed-in account, to show which one is in use. Undefined when Google does not say. */
export async function accountEmail(token: string): Promise<string | undefined> {
  const res = await call(token, `${ABOUT}?fields=user(emailAddress)`);
  const email = (await res.json()).user?.emailAddress;
  return typeof email === 'string' ? email : undefined;
}

/** Every backup of this app in the Drive, newest first. */
export async function listBackups(token: string, signal?: AbortSignal): Promise<DriveBackup[]> {
  return (await list(token, 'backup', signal)).map((f) => ({
    id: String(f.id),
    name: String(f.name),
    size: Number(f.size),
    createdAt: Date.parse(String(f.createdTime)),
    install: (f.appProperties as { install?: string } | undefined)?.install,
  }));
}

async function folderId(token: string, signal?: AbortSignal): Promise<string> {
  const found = (await list(token, 'folder', signal))[0];
  if (found) return String(found.id);
  const folder = { name: 'AtlasScrap', mimeType: FOLDER, appProperties: { atlasscrap: 'folder' } };
  return (await (await call(token, `${API}?fields=id`, json('POST', folder, signal))).json()).id;
}

/** Bytes the server has, from "Range: bytes=0-123"; undefined when absent or hidden from scripts. */
function received(res: Response): number | undefined {
  const end = res.headers.get('Range')?.match(/-(\d+)$/)?.[1];
  return end === undefined ? undefined : Number(end) + 1;
}

type Uploaded = { id: string; size: string };

/** Sends the file in chunks. Undefined: the position was lost, start a new session. */
async function send(uri: string, blob: Blob, { signal, onProgress }: Opts) {
  // no Authorization: the session address itself is the permission, and it outlives the token
  const put = (range: string, body?: Blob) =>
    request(uri, { method: 'PUT', headers: { 'Content-Range': range }, body, signal });
  let at = 0;
  let tries = 0;
  while (at < blob.size) {
    const end = Math.min(at + CHUNK, blob.size);
    let res = await put(`bytes ${at}-${end - 1}/${blob.size}`, blob.slice(at, end));
    if (res?.status === 308) {
      const next = received(res) ?? end;
      if (next > at) tries = 0;
      else if (++tries === TRIES) throw new DriveError('failed'); // no progress
      at = next;
      onProgress?.(at, blob.size);
      continue;
    }
    if (!res?.ok) {
      const { code, retry } = res ? await errorOf(res) : { code: 'offline' as const, retry: true };
      // 400: Drive holds another position than we think (an answer was lost)
      if (code === 'gone' || res?.status === 400) return undefined;
      if (!retry || ++tries === TRIES) throw new DriveError(code);
      await wait(tries, signal);
      // how much arrived? (the whole file may have, with only the answer lost)
      res = await put(`bytes */${blob.size}`);
      if (res?.status === 308) {
        const has = received(res);
        if (has === undefined) return undefined;
        at = has;
      }
      if (!res?.ok) continue;
    }
    onProgress?.(blob.size, blob.size);
    return (await res.json()) as Uploaded;
  }
  return undefined;
}

/** Uploads one backup and checks that Drive holds all of it. */
export async function uploadBackup(
  token: string,
  blob: Blob,
  { name, install, signal, onProgress }: { name: string; install: string } & Opts,
): Promise<string> {
  const parent = await folderId(token, signal);
  const start = json(
    'POST',
    { name, parents: [parent], appProperties: { atlasscrap: 'backup', install } },
    signal,
  );
  start.headers = {
    ...start.headers,
    'X-Upload-Content-Type': 'application/zip',
    'X-Upload-Content-Length': String(blob.size),
  };
  for (let tries = 1; tries < TRIES; tries++) {
    const res = await call(token, `${UPLOAD}?uploadType=resumable&fields=id,size`, start);
    const uri = res.headers.get('Location'); // a secret: never stored or logged
    if (!uri) break;
    const file = await send(uri, blob, { signal, onProgress });
    if (!file) continue;
    if (Number(file.size) === blob.size) return file.id;
    await trash(token, file.id).catch(() => {}); // incomplete: do not leave it looking like a backup
    break;
  }
  throw new DriveError('failed');
}

const trash = (token: string, id: string) =>
  call(token, `${API}/${encodeURIComponent(id)}?fields=id`, json('PATCH', { trashed: true }));

/** Moves this browser's older backups to the Drive trash (restorable there for 30 days). */
export async function trashOld(token: string, install: string) {
  const mine = (await listBackups(token)).filter((f) => f.install === install);
  for (const f of mine.slice(KEEP)) await trash(token, f.id);
}

/** A download that can go on after a lost connection or a new sign-in: finished parts are kept. */
export interface Download {
  file: DriveBackup;
  parts: Blob[];
  done: number;
}

export async function download(token: string, d: Download, { signal, onProgress }: Opts = {}) {
  const url = `${API}/${encodeURIComponent(d.file.id)}?alt=media`;
  while (d.done < d.file.size) {
    const end = Math.min(d.done + CHUNK, d.file.size) - 1;
    let part: Blob | undefined;
    for (let tries = 1; !part; tries++) {
      const res = await call(token, url, { headers: { Range: `bytes=${d.done}-${end}` }, signal });
      if (res.status !== 206) {
        d.parts = []; // the whole file at once
        d.done = 0;
      }
      part = await res.blob().catch(() => undefined); // cut off in the middle
      signal?.throwIfAborted();
      if (!part && tries === TRIES) throw new DriveError('offline');
    }
    if (!part.size) throw new DriveError('failed');
    d.parts.push(part);
    d.done += part.size;
    onProgress?.(d.done, d.file.size);
  }
  if (d.done !== d.file.size) throw new DriveError('failed');
  return new File(d.parts, d.file.name, { type: 'application/zip' });
}
