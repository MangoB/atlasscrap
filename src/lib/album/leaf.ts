// The sheet of an album while it turns: both of its sides cut into strips that bend, hinged on the
// left. It is made of copies and lives only as long as the turn (text is not crisp in 3D).
const STRIPS = 6;
const OVERLAP = 0.6; // px: a hair, or the paper behind shines through between two strips

const div = (cls: string, parent: Element) => {
  const e = document.createElement('div');
  e.className = cls;
  parent.append(e);
  return e;
};

export interface Leaf {
  /** 0 = lying on the right (or in view, one page at a time), 1 = turned over. */
  turn(p: number): void;
  remove(): void;
}

/**
 * Builds the sheet in `host`, which covers exactly the place of the page. Its width should divide by 6,
 * or seams show. `front` and `back` are copied; null is blank paper.
 */
export function makeLeaf(host: HTMLElement, front: Element | null, back: Element | null): Leaf {
  const width = host.offsetWidth;
  const w = width / STRIPS;
  const leaf = div('leaf', host);
  const cast = div('cast', leaf);
  const shades: HTMLElement[] = [];

  const face = (cls: string, page: Element | null, left: number) => {
    const el = div(`face ${cls}`, leaf);
    el.style.width = `${w + OVERLAP}px`;
    const sheet = div('sheet', el);
    sheet.style.width = `${width}px`;
    sheet.style.left = `${-left}px`;
    const copy = page?.cloneNode(true) as Element | undefined;
    for (const e of copy?.querySelectorAll('[id]') ?? []) e.removeAttribute('id');
    if (copy) sheet.append(copy);
    shades.push(div('shade', sheet)); // one gradient over the whole side: a shade per strip shows bands
    return el;
  };
  // Each strip stands in space by itself. The free edge is always nearest to the eye, so drawing them
  // in order is right, without preserve-3d (Chrome then left out parts of the far side).
  const strips = Array.from({ length: STRIPS }, (_, i) => [
    face('front', front, i * w),
    face('back', back, (STRIPS - 1 - i) * w),
  ]);

  return {
    turn(p) {
      // the free edge leads and the part at the spine lags, so the sheet bends
      const arc = Math.sin(Math.PI * p);
      const bend = 70 * arc;
      let [x, z, angle] = [0, 0, 0];
      strips.forEach(([f, b], i) => {
        angle += i ? bend / (STRIPS - 1) : 180 * p - bend * 0.55;
        const at = `translate3d(${x}px, 0, ${z}px) rotateY(${-angle}deg)`;
        f.style.transform = at;
        b.style.transform = `${at} translateX(${w}px) rotateY(180deg)`;
        x += w * Math.cos((angle * Math.PI) / 180);
        z += w * Math.sin((angle * Math.PI) / 180);
      });
      for (const s of shades) s.style.opacity = String(0.5 * arc);
      cast.style.opacity = String(0.3 * (1 - p) * Math.min(1, p * 6));
    },
    remove: () => leaf.remove(),
  };
}
