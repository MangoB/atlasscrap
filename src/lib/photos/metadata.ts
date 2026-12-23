// Removes everything but the picture from a stored JPEG/WebP (R4): the app never writes EXIF, GPS or
// XMP itself, but a backup edited or made elsewhere can carry them. Lossless: segments are dropped,
// pixels are not touched. Colour profiles stay, so colours do not shift.

const ascii = (b: Uint8Array, at: number, n: number) =>
  String.fromCharCode(...b.subarray(at, at + n));

function join(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** True when the EXIF (TIFF) block asks viewers to turn or mirror the picture. */
function turned(tiff: Uint8Array): boolean {
  const v = new DataView(tiff.buffer, tiff.byteOffset, tiff.length);
  try {
    const le = v.getUint16(0) === 0x4949;
    const ifd = v.getUint32(4, le);
    for (let i = 0, n = v.getUint16(ifd, le); i < n; i++) {
      const at = ifd + 2 + i * 12;
      if (v.getUint16(at, le) === 0x0112) return v.getUint16(at + 8, le) > 1;
    }
  } catch {
    // damaged EXIF: viewers ignore it too
  }
  return false;
}

/**
 * The same picture without metadata, or null when that cannot be done by dropping parts (the
 * picture relies on an EXIF rotation, is animated, or is oddly built): draw it again instead.
 */
export function stripMetadata(b: Uint8Array): Uint8Array | null {
  return b[0] === 0xff ? stripJpeg(b) : stripWebp(b);
}

function stripJpeg(b: Uint8Array): Uint8Array | null {
  const keep = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++; // fill byte
      continue;
    }
    if (m === 0xd9) break;
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
    if (m < 0xc0 || (m >= 0xd0 && m <= 0xd8) || end < i + 4 || end > b.length) return null;
    const ok =
      // JFIF without a thumbnail, the ICC profile, Adobe's colour transform
      (m === 0xe0 && end === i + 18 && ascii(b, i + 4, 4) === 'JFIF') ||
      (m === 0xe2 && ascii(b, i + 4, 11) === 'ICC_PROFILE') ||
      (m === 0xee && end === i + 16 && ascii(b, i + 4, 5) === 'Adobe') ||
      // tables, frame and scan headers; not comments (fe) or rare ones a viewer skips over
      (m < 0xe0 && ![0xc8, 0xdc, 0xde, 0xdf].includes(m));
    if (m === 0xe1 && ascii(b, i + 4, 4) === 'Exif' && turned(b.subarray(i + 10, end))) return null;
    let stop = end;
    if (m === 0xda) {
      // scan data runs to the next real marker (ff 00 and restart markers belong to it)
      while (
        stop < b.length &&
        !(b[stop] === 0xff && b[stop + 1] > 0 && (b[stop + 1] < 0xd0 || b[stop + 1] > 0xd7))
      )
        stop++;
    }
    if (ok) keep.push(b.subarray(i, stop));
    i = stop;
  }
  // whatever follows the end marker (a second picture, a hidden file) goes too
  keep.push(new Uint8Array([0xff, 0xd9]));
  return join(keep);
}

function stripWebp(b: Uint8Array): Uint8Array | null {
  const size = (at: number) =>
    (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
  const riffEnd = Math.min(b.length, 8 + size(4));
  const keep: Uint8Array[] = [];
  for (let i = 12; i + 8 <= riffEnd;) {
    const tag = ascii(b, i, 4);
    const n = size(i + 4);
    const end = i + 8 + n + (n % 2);
    if (i + 8 + n > riffEnd || tag.startsWith('ANI') || tag === 'ANMF') return null;
    if (tag === 'EXIF') {
      const at = ascii(b, i + 8, 4) === 'Exif' ? i + 14 : i + 8; // some writers keep JPEG's prefix
      if (turned(b.subarray(at, end))) return null;
    }
    if (tag === 'VP8X') {
      const head = b.slice(i, end);
      head[8] &= ~0x0c; // no EXIF, no XMP
      keep.push(head);
    } else if (['VP8 ', 'VP8L', 'ALPH', 'ICCP'].includes(tag)) keep.push(b.subarray(i, end));
    i = end;
  }
  const out = join([b.subarray(0, 12), ...keep]);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}
