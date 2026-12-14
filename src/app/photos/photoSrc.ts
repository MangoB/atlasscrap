import type { Attachment } from 'svelte/attachments';
import type { Variant } from '../../lib/db/schema';
import { acquire, release } from '../../lib/photos/urlCache';

/**
 * `<img {@attach photoSrc(id, 'thumb')}>` or an SVG `<image>`: sets the URL from the URL cache and
 * lets go on teardown. A photo that is not stored leaves the element empty (the map shows colour).
 */
export function photoSrc(
  id: string,
  variant: Variant,
): Attachment<HTMLImageElement | SVGImageElement> {
  return (img) => {
    let gone = false;
    let held = false;
    acquire(id, variant)
      .then(async (url) => {
        if (!url) return;
        if (img instanceof SVGImageElement) {
          // decode first: the previous picture stays until the new one can be painted at once
          const probe = new Image();
          probe.src = url;
          await probe.decode().catch(() => {});
        }
        if (gone) return release(id, variant);
        held = true;
        if (img instanceof SVGImageElement) img.setAttribute('href', url);
        else img.src = url;
      })
      .catch(() => {});
    return () => {
      gone = true;
      if (held) release(id, variant); // src stays: the URL is revoked only once nobody re-acquires it
    };
  };
}
