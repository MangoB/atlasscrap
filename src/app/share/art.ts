// The app's own SVG art (seals, mascot) as images for the share canvas: rendered once in a hidden
// box so the page CSS applies, then the computed colours are written onto the elements and the
// SVG is loaded from a blob: URL (CSP img-src allows blob:, not data:).
import { flushSync, mount, unmount, type Component } from 'svelte';

const PAINT = [
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
] as const;
const NS = 'http://www.w3.org/2000/svg';

function inline(svg: SVGSVGElement) {
  const els = [svg, ...svg.querySelectorAll<SVGElement>('*')];
  // read every style first: dropping a parent's class would change its children's styles
  const paint = els.map((el) => {
    const css = getComputedStyle(el);
    return PAINT.map((k) => [k, css.getPropertyValue(k)] as const);
  });
  els.forEach((el, i) => {
    for (const [k, v] of paint[i]) if (v) el.setAttribute(k, v);
    el.removeAttribute('class');
  });
}

function toImage(svg: Element): Promise<HTMLImageElement> {
  svg.setAttribute('xmlns', NS);
  const url = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }),
  );
  const img = new Image();
  // onload rather than decode(): older Safari rejects decode() for SVG from blob: URLs
  return new Promise((res, rej) => {
    img.onload = () => (URL.revokeObjectURL(url), res(img));
    img.onerror = (e) => (URL.revokeObjectURL(url), rej(e));
    img.src = url;
  });
}

/**
 * Renders a component into `host` (a hidden, attached box), inlines its paint and returns it as an
 * image. Seal = a 100x100 frame with a 24x24 lucide icon on top, merged into one SVG.
 */
export async function artImage<P extends Record<string, unknown>>(
  host: HTMLElement,
  C: Component<P>,
  props: P,
  size: number,
): Promise<HTMLImageElement> {
  const app = mount(C, { target: host, props });
  flushSync();
  try {
    const svgs = [...host.querySelectorAll('svg')];
    svgs.forEach(inline);
    const [frame, icon] = svgs;
    const out = frame.cloneNode(true) as SVGSVGElement;
    out.setAttribute('width', String(size));
    out.setAttribute(
      'height',
      String(Math.round((size * frame.viewBox.baseVal.height) / frame.viewBox.baseVal.width)),
    );
    if (icon) {
      // the icon sits in the middle third of the seal (as .icon does on the page)
      const copy = icon.cloneNode(true) as SVGSVGElement;
      for (const [k, v] of Object.entries({ x: '32', y: '32', width: '36', height: '36' }))
        copy.setAttribute(k, v);
      out.append(copy);
    }
    return await toImage(out);
  } finally {
    unmount(app);
  }
}
