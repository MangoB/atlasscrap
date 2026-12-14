import { describe, it, expect } from 'vitest';
import { mergeTable } from '../src/lib/db/merge';

type R = { id: string; updatedAt: number; deleted?: true; v?: string };
const m = (l: R[], i: R[]) =>
  mergeTable(l, i, (r) => r.id).map((r) => r.id + ':' + (r.deleted ? 'X' : r.v));

describe('mergeTable', () => {
  it('new incoming record is added', () =>
    expect(m([], [{ id: 'a', updatedAt: 1, v: '1' }])).toEqual(['a:1']));
  it('local-only record untouched', () =>
    expect(m([{ id: 'a', updatedAt: 1, v: '1' }], [])).toEqual([]));
  it('newer incoming wins', () =>
    expect(m([{ id: 'a', updatedAt: 1, v: 'L' }], [{ id: 'a', updatedAt: 2, v: 'I' }])).toEqual([
      'a:I',
    ]));
  it('older incoming loses', () =>
    expect(m([{ id: 'a', updatedAt: 3, v: 'L' }], [{ id: 'a', updatedAt: 2, v: 'I' }])).toEqual(
      [],
    ));
  it('newer incoming tombstone deletes', () =>
    expect(
      m([{ id: 'a', updatedAt: 1, v: 'L' }], [{ id: 'a', updatedAt: 2, deleted: true }]),
    ).toEqual(['a:X']));
  it('local tombstone beats older incoming edit (no resurrection)', () =>
    expect(
      m([{ id: 'a', updatedAt: 5, deleted: true }], [{ id: 'a', updatedAt: 4, v: 'I' }]),
    ).toEqual([]));
  it('incoming edit newer than local tombstone resurrects', () =>
    expect(
      m([{ id: 'a', updatedAt: 5, deleted: true }], [{ id: 'a', updatedAt: 6, v: 'I' }]),
    ).toEqual(['a:I']));
  it('tie: tombstone wins', () =>
    expect(
      m([{ id: 'a', updatedAt: 5, v: 'L' }], [{ id: 'a', updatedAt: 5, deleted: true }]),
    ).toEqual(['a:X']));
  it('tie: equal live records keep local', () =>
    expect(m([{ id: 'a', updatedAt: 5, v: 'L' }], [{ id: 'a', updatedAt: 5, v: 'I' }])).toEqual(
      [],
    ));
  it('incoming tombstone for unknown key is stored', () =>
    expect(m([], [{ id: 'z', updatedAt: 1, deleted: true }])).toEqual(['z:X']));
  it('rejects missing updatedAt (trust boundary)', () =>
    expect(() => m([], [{ id: 'a' } as R])).toThrow());
  it('duplicate keys in one import: newest wins', () =>
    expect(
      m(
        [],
        [
          { id: 'a', updatedAt: 5, v: 'new' },
          { id: 'a', updatedAt: 3, v: 'old' },
        ],
      ),
    ).toEqual(['a:new']));
  it('idempotent: merging the result again writes nothing', () => {
    const local: R[] = [{ id: 'a', updatedAt: 1, v: 'L' }];
    const inc: R[] = [
      { id: 'a', updatedAt: 2, v: 'I' },
      { id: 'b', updatedAt: 1, deleted: true },
    ];
    const w = mergeTable(local, inc, (r) => r.id);
    const after = [...w, ...local.filter((l) => !w.some((x) => x.id === l.id))];
    expect(mergeTable(after, inc, (r) => r.id)).toEqual([]);
  });
});
