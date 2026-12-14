import type { Attachment } from 'svelte/attachments';
import type { Variant } from '../../lib/db/schema';
import { acquire, release } from '../../lib/photos/urlCache';

/** `<img {@attach photoSrc(id, 'thumb')}>`: sets src from the URL cache and lets go on teardown. */
export function photoSrc(id: string, variant: Variant): Attachment<HTMLImageElement> {
  return (img) => {
    let gone = false;
    let held = false;
    acquire(id, variant).then(
      (url) => {
        if (!url) return;
        if (gone) return release(id, variant);
        held = true;
        img.src = url;
      },
      () => {},
    );
    return () => {
      gone = true;
      if (held) release(id, variant); // src stays: the URL is revoked only once nobody re-acquires it
    };
  };
}
