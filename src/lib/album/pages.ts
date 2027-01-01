/** How the photos of one page are placed: one alone, side by side, stacked, one big and two small, 2x2. */
export type Layout = 'one' | 'cols' | 'rows' | 'big-top' | 'big-left' | 'grid';

export type Page<P> =
  | { kind: 'cover' | 'note' | 'empty' | 'places' | 'blank' }
  | { kind: 'photos'; photos: P[]; layout: Layout };

interface Size {
  width: number;
  height: number;
}

const RHYTHM = [1, 2, 3, 4]; // photos per page, over and over

function layoutOf(group: readonly Size[]): Layout {
  const wide = (p: Size) => p.width >= p.height;
  if (group.length === 1) return 'one';
  if (group.length === 2) return group.some(wide) ? 'rows' : 'cols';
  if (group.length === 3) return wide(group[0]) ? 'big-top' : 'big-left';
  return 'grid';
}

/** The pages of a trip album, photos in their own order. */
export function albumPages<P extends Size>(photos: readonly P[], hasNote: boolean): Page<P>[] {
  const pages: Page<P>[] = [{ kind: 'cover' }];
  if (hasNote) pages.push({ kind: 'note' });
  for (let i = 0, n = 0; i < photos.length; n++) {
    const group = photos.slice(i, i + RHYTHM[n % RHYTHM.length]);
    pages.push({ kind: 'photos', photos: group, layout: layoutOf(group) });
    i += group.length;
  }
  if (!photos.length) pages.push({ kind: 'empty' });
  pages.push({ kind: 'places' });
  return pages;
}

/** Pages side by side; a last page without a partner gets blank paper. */
export function spreads<P>(pages: readonly Page<P>[], perView: 1 | 2): Page<P>[][] {
  const out: Page<P>[][] = [];
  for (let i = 0; i < pages.length; i += perView) out.push(pages.slice(i, i + perView));
  if (out.at(-1)!.length < perView) out.at(-1)!.push({ kind: 'blank' });
  return out;
}
