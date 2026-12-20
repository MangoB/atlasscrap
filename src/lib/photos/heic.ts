// Loaded lazily (own chunk + .wasm) only when the browser cannot decode a HEIC file itself.
// libheif-js is LGPL-3.0; it stays a separately loaded module.
import factory, { type LibHeif } from 'libheif-js/libheif-wasm/libheif.js';
import wasmUrl from 'libheif-js/libheif-wasm/libheif.wasm?url';
import { MAX_PIXELS } from './process';

let lib: Promise<LibHeif> | undefined;

function load(): Promise<LibHeif> {
  lib ??= fetch(wasmUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`libheif wasm: HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .then((wasmBinary) => factory({ wasmBinary }))
    .catch((e) => {
      lib = undefined; // allow a retry after a failed download
      throw e;
    });
  return lib;
}

export async function decodeHeic(buffer: ArrayBuffer): Promise<ImageBitmap> {
  const heif = await load();
  const decoder = new heif.HeifDecoder();
  let images: ReturnType<typeof decoder.decode> = [];
  try {
    images = decoder.decode(buffer);
    const image = images.find((i) => i.is_primary()) ?? images[0];
    if (!image) throw new Error('HEIF: no image found');
    // check the header's size before allocating the pixels (a crafted file could claim a huge one)
    if (image.get_width() * image.get_height() > MAX_PIXELS) throw new Error('HEIF: too large');
    const pixels = await new Promise<ImageData>((resolve, reject) =>
      image.display(new ImageData(image.get_width(), image.get_height()), (d) =>
        d ? resolve(d) : reject(new Error('HEIF: decode failed')),
      ),
    );
    return await createImageBitmap(pixels);
  } finally {
    images.forEach((i) => i.free());
    if (decoder.decoder) heif.heif_context_free(decoder.decoder);
  }
}
