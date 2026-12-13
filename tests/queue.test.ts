import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPhotoQueue } from '../src/lib/photos/queue';

// Fake worker: answers only when the test says so.
class FakeWorker extends EventTarget {
  static all: FakeWorker[] = [];
  terminated = false;
  last?: { id: number };
  constructor() {
    super();
    FakeWorker.all.push(this);
  }
  postMessage(msg: { id: number }) {
    this.last = msg;
  }
  terminate() {
    this.terminated = true;
  }
  reply() {
    this.dispatchEvent(
      new MessageEvent('message', { data: { id: this.last!.id, ok: false, code: 'unreadable' } }),
    );
  }
}

afterEach(() => {
  FakeWorker.all = [];
  vi.unstubAllGlobals();
});

describe('photo queue', () => {
  it('runs at most 2 at a time and reuses workers', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const q = createPhotoQueue();
    const jobs = [1, 2, 3].map(() => q.process(new File([], 'a.jpg')));
    await Promise.resolve();
    expect(FakeWorker.all).toHaveLength(2);
    FakeWorker.all[0].reply();
    await jobs[0];
    await new Promise((r) => setTimeout(r));
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all[0].last!.id).toBe(2);
  });

  it('dispose stops busy workers and cancels queued jobs', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const q = createPhotoQueue();
    const jobs = [1, 2, 3, 4].map(() => q.process(new File([], 'a.jpg')));
    await Promise.resolve();
    q.dispose();
    const results = await Promise.all(jobs);
    expect(results.map((r) => !r.ok && r.code)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
      'cancelled',
    ]);
    expect(FakeWorker.all).toHaveLength(2);
    expect(FakeWorker.all.every((w) => w.terminated)).toBe(true);
    expect(await q.process(new File([], 'b.jpg'))).toEqual({ ok: false, code: 'cancelled' });
  });

  it('messageerror fails the job without waiting for the timeout', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const q = createPhotoQueue();
    const job = q.process(new File([], 'a.jpg'));
    await Promise.resolve();
    FakeWorker.all[0].dispatchEvent(new Event('messageerror'));
    expect(await job).toEqual({ ok: false, code: 'unreadable' });
    expect(FakeWorker.all[0].terminated).toBe(true);
  });
});
