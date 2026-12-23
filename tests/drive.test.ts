import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CHUNK, download, listBackups, trashOld, uploadBackup } from '../src/lib/drive/api';

const SESSION = 'https://www.googleapis.com/upload/session/secret';
const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const failure = (status: number, reason: string) =>
  json({ error: { errors: [{ reason }] } }, status);

/** A small Google Drive: resumable sessions, search by appProperties, trash and ranged downloads. */
function fakeDrive({ hideRange = false } = {}) {
  type F = {
    id: string;
    name: string;
    size: number;
    props: Record<string, string>;
    trashed?: boolean;
  };
  const drive = {
    files: [] as F[],
    received: 0,
    sessions: 0,
    chunks: [] as string[],
    content: new Uint8Array(),
    /** answers a request instead of the drive; undefined = behave normally, 'cut' = network error */
    intercept: (() => undefined) as (r: {
      method: string;
      url: URL;
      headers: Headers;
      n: number;
    }) => Response | 'cut' | undefined,
  };
  let n = 0;
  let meta: { name: string; appProperties: Record<string, string> };
  let total = 0;
  const partial = () =>
    new Response(null, {
      status: 308,
      headers: drive.received && !hideRange ? { Range: `bytes=0-${drive.received - 1}` } : {},
    });
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    const method = init.method ?? 'GET';
    const odd = drive.intercept({ method, url, headers, n: ++n });
    if (odd === 'cut') throw new TypeError('Failed to fetch');
    if (odd) return odd;
    if (input === SESSION) {
      expect(headers.has('Authorization')).toBe(false);
      const range = headers.get('Content-Range')!;
      const at = range.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
      if (at) {
        drive.chunks.push(range);
        if (Number(at[1]) !== drive.received) return failure(400, 'badRequest');
        drive.received = Number(at[2]) + 1;
      }
      if (drive.received < total) return partial();
      const id = `f${drive.files.length + 1}`;
      drive.files.unshift({ id, name: meta.name, size: total, props: meta.appProperties });
      return json({ id, size: String(total) });
    }
    if (headers.get('Authorization') !== 'Bearer tok') return failure(401, 'authError');
    if (url.pathname.startsWith('/upload/')) {
      drive.sessions++;
      drive.received = 0;
      total = Number(headers.get('X-Upload-Content-Length'));
      meta = JSON.parse(init.body as string);
      return json({}, 200, { Location: SESSION });
    }
    const id = url.pathname.split('/files/')[1];
    if (method === 'GET' && !id) {
      const kind = url.searchParams.get('q')!.match(/value='(\w+)'/)![1];
      return json({
        files: drive.files
          .filter((f) => !f.trashed && f.props.atlasscrap === kind)
          .map((f) => ({
            ...f,
            size: String(f.size),
            createdTime: '2026-12-24T00:00:00Z',
            appProperties: f.props,
          })),
      });
    }
    if (method === 'POST') {
      const body = JSON.parse(init.body as string);
      drive.files.push({ id: 'folder', name: body.name, size: 0, props: body.appProperties });
      return json({ id: 'folder' });
    }
    const file = drive.files.find((f) => f.id === id)!;
    if (method === 'PATCH') {
      file.trashed = JSON.parse(init.body as string).trashed;
      return json({ id });
    }
    const [, from, to] = headers.get('Range')!.match(/^bytes=(\d+)-(\d+)$/)!;
    return new Response(drive.content.slice(Number(from), Number(to) + 1), { status: 206 });
  });
  return drive;
}

const big = new Blob([new Uint8Array(CHUNK * 2 + 10)]);
const up = (blob = big, extra = {}) =>
  uploadBackup('tok', blob, { name: 'b.zip', install: 'me', ...extra });
const code = (c: string) => expect.objectContaining({ code: c });

const later = setTimeout;
beforeEach(() => {
  vi.stubGlobal('setTimeout', (f: () => void) => later(f, 0)); // no waiting between retries
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test.each([false, true])(
  'uploads in chunks and creates the folder once (Range hidden: %s)',
  async (hideRange) => {
    const drive = fakeDrive({ hideRange });
    const seen: number[] = [];
    expect(await up(big, { onProgress: (d: number) => seen.push(d) })).toBe('f2');
    expect(drive.chunks).toEqual([
      `bytes 0-${CHUNK - 1}/${big.size}`,
      `bytes ${CHUNK}-${CHUNK * 2 - 1}/${big.size}`,
      `bytes ${CHUNK * 2}-${big.size - 1}/${big.size}`,
    ]);
    expect(seen).toEqual([CHUNK, CHUNK * 2, big.size]);
    await up();
    expect(drive.files.filter((f) => f.props.atlasscrap === 'folder')).toHaveLength(1);
  },
);

test('a lost connection goes on from what Drive has', async () => {
  const drive = fakeDrive();
  let cut = false;
  drive.intercept = ({ headers }) => {
    if (cut || !headers.get('Content-Range')?.startsWith(`bytes ${CHUNK}-`)) return;
    cut = true;
    return 'cut';
  };
  await up();
  expect(drive.sessions).toBe(1);
  expect(drive.received).toBe(big.size);
});

test('a lost connection with Range hidden starts a new session, never guesses', async () => {
  const drive = fakeDrive({ hideRange: true });
  let cut = false;
  drive.intercept = ({ headers }) => {
    if (cut || !headers.get('Content-Range')?.startsWith(`bytes ${CHUNK}-`)) return;
    cut = true;
    return 'cut';
  };
  await up();
  expect(drive.sessions).toBe(2);
});

test('only the last answer was lost: the file is found complete, not sent twice', async () => {
  const drive = fakeDrive();
  let cut = false;
  drive.intercept = ({ headers }) => {
    if (cut || !headers.get('Content-Range')?.startsWith(`bytes ${CHUNK * 2}-`)) return;
    cut = true;
    drive.received = big.size; // it arrived
    return 'cut';
  };
  await up();
  expect(drive.files.filter((f) => f.props.atlasscrap === 'backup')).toHaveLength(1);
});

test('an expired session starts again; a short file is an error and is not left behind', async () => {
  const drive = fakeDrive();
  let once = false;
  drive.intercept = ({ url }) => {
    if (once || url.href !== SESSION) return;
    once = true;
    return failure(404, 'notFound');
  };
  await up();
  expect(drive.sessions).toBe(2);

  drive.intercept = ({ url }) => (url.href === SESSION ? json({ id: 'f2', size: '3' }) : undefined);
  await expect(up()).rejects.toEqual(code('failed'));
  expect(drive.files.find((f) => f.id === 'f2')!.trashed).toBe(true);
});

test.each([
  [403, 'storageQuotaExceeded', 'full'],
  [403, 'accessNotConfigured', 'disabled'],
  [403, 'insufficientPermissions', 'denied'],
  [401, 'authError', 'expired'],
])('%i %s is reported at once as "%s"', async (status, reason, expected) => {
  const drive = fakeDrive();
  let calls = 0;
  drive.intercept = () => (calls++, failure(status, reason));
  await expect(up()).rejects.toEqual(code(expected));
  expect(calls).toBe(1);
});

test('server and rate errors are retried, then reported; offline too', async () => {
  const drive = fakeDrive();
  drive.intercept = ({ n }) =>
    n === 1 ? failure(503, '') : n === 2 ? failure(403, 'userRateLimitExceeded') : undefined;
  await up();
  drive.intercept = () => failure(500, '');
  await expect(up()).rejects.toEqual(code('failed'));
  drive.intercept = () => 'cut';
  await expect(up()).rejects.toEqual(code('offline'));
});

test('a chunk stored but unanswered, with the status check lost too, starts again', async () => {
  const drive = fakeDrive();
  let cuts = 0;
  drive.intercept = ({ headers }) => {
    const range = headers.get('Content-Range') ?? '';
    if (cuts === 0 && range.startsWith(`bytes ${CHUNK}-`)) {
      drive.received = CHUNK * 2;
      return (cuts++, 'cut');
    }
    if (cuts === 1 && range.startsWith('bytes *')) return (cuts++, 'cut');
  };
  await up();
  expect(drive.sessions).toBe(2);
});

test('a server that never moves on is an error, not an endless loop', async () => {
  const drive = fakeDrive();
  let sent = 0;
  drive.intercept = ({ url }) =>
    url.href === SESSION
      ? (sent++, new Response(null, { status: 308, headers: { Range: 'bytes=0-9' } }))
      : undefined;
  await expect(up()).rejects.toEqual(code('failed'));
  expect(sent).toBeLessThan(10);
});

test('the Drive API being off is recognised in the newer error format', async () => {
  const drive = fakeDrive();
  drive.intercept = () => json({ error: { details: [{ reason: 'SERVICE_DISABLED' }] } }, 403);
  await expect(up()).rejects.toEqual(code('disabled'));
});

test('cancel stops the upload', async () => {
  const drive = fakeDrive();
  const ctl = new AbortController();
  await expect(up(big, { signal: ctl.signal, onProgress: () => ctl.abort() })).rejects.toThrow();
  expect(drive.chunks).toHaveLength(1);
});

test('keeps the latest 5 of this browser; other browsers and other files are left alone', async () => {
  const drive = fakeDrive();
  const small = new Blob(['zip']);
  await uploadBackup('tok', small, { name: 'other.zip', install: 'other' });
  for (let i = 0; i < 7; i++) await up(small);
  await trashOld('tok', 'me');
  const left = await listBackups('tok');
  expect(left.filter((f) => f.install === 'me').map((f) => f.id)).toEqual([
    'f9',
    'f8',
    'f7',
    'f6',
    'f5',
  ]);
  expect(left.filter((f) => f.install === 'other')).toHaveLength(1);
  expect(drive.files.find((f) => f.id === 'folder')!.trashed).toBeUndefined();
});

const parts = (size: number) => ({
  file: { id: 'x', name: 'b.zip', size, createdAt: 0 },
  parts: [] as Blob[],
  done: 0,
});

test('downloads in parts; after a sign-in expiry it goes on from the finished ones', async () => {
  const drive = fakeDrive();
  drive.content = new Uint8Array(CHUNK + 5).map((_, i) => i % 251);
  const d = parts(CHUNK + 5);
  drive.intercept = ({ headers }) =>
    headers.get('Range')!.startsWith(`bytes=${CHUNK}`) ? failure(401, 'authError') : undefined;
  await expect(download('tok', d)).rejects.toEqual(code('expired'));
  expect(d.done).toBe(CHUNK);
  drive.intercept = () => undefined;
  const file = await download('tok', d);
  // not toEqual: it takes seconds on 8 MiB
  expect(Buffer.from(await file.arrayBuffer()).equals(drive.content)).toBe(true);
});

test('a server that ignores Range sends the whole file; a wrong size is refused', async () => {
  const drive = fakeDrive();
  drive.intercept = () => new Response('12345', { status: 200 });
  expect(await (await download('tok', parts(5))).text()).toBe('12345');
  await expect(download('tok', parts(4))).rejects.toEqual(code('failed'));
});
