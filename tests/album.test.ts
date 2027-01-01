import { describe, expect, it } from 'vitest';
import { albumPages, spreads } from '../src/lib/album/pages';

const photo = (i: number) => ({
  id: i,
  width: i % 3 ? 2048 : 1536,
  height: i % 3 ? 1536 : 2048,
});
const some = (n: number) => Array.from({ length: n }, (_, i) => photo(i));

describe('albumPages', () => {
  it.each([0, 1, 5, 10, 30])('%i photos: all of them, in order, 1 to 4 on a page', (n) => {
    for (const note of [true, false]) {
      const pages = albumPages(some(n), note);
      expect(pages[0].kind).toBe('cover');
      expect(pages.at(-1)!.kind).toBe('places');
      expect(pages.filter((p) => p.kind === 'note')).toHaveLength(note ? 1 : 0);
      expect(pages.some((p) => p.kind === 'empty')).toBe(n === 0);
      const groups = pages.flatMap((p) => (p.kind === 'photos' ? [p.photos] : []));
      expect(groups.flat().map((p) => p.id)).toEqual(some(n).map((p) => p.id));
      expect(groups.every((g) => g.length >= 1 && g.length <= 4)).toBe(true);
    }
  });
  it('places photos by their shape', () => {
    const tall = { width: 3, height: 4 };
    const wide = { width: 4, height: 3 };
    const layouts = (list: (typeof tall)[]) =>
      albumPages(list, false).flatMap((p) => (p.kind === 'photos' ? [p.layout] : []));
    expect(layouts([wide, tall, tall])).toEqual(['one', 'cols']);
    expect(layouts([wide, tall, wide])).toEqual(['one', 'rows']);
    expect(layouts([wide, wide, wide, wide, tall, tall])).toEqual(['one', 'rows', 'big-top']);
    expect(layouts([...Array(10)].map(() => tall))).toEqual(['one', 'cols', 'big-left', 'grid']);
  });
});

describe('spreads', () => {
  it('pairs pages and ends an odd count with blank paper', () => {
    const pages = albumPages(some(1), false); // cover, photo, places
    expect(spreads(pages, 2).map((s) => s.map((p) => p.kind))).toEqual([
      ['cover', 'photos'],
      ['places', 'blank'],
    ]);
    expect(spreads(pages, 1)).toHaveLength(3);
    expect(spreads(albumPages(some(1), true), 2).flat()).toHaveLength(4);
  });
});
