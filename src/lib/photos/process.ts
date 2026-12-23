// Runs inside the photo Web Worker. Turns one user file into the stored display + thumb images.
import { readCaptureDate } from './exif';

export const DISPLAY_EDGE = 2048;
export const THUMB_EDGE = 512;
export const MAX_INPUT_BYTES = 50 * 1024 * 1024;
export const MAX_PIXELS = 100_000_000; // ~100 MP: larger images are rejected (decompression bombs)
const ACCEPTED = /^image\/(jpeg|png|webp|heic|heif)$/;
const ACCEPTED_NAME = /\.(jpe?g|png|webp|heic|heif)$/i; // for files the OS gives no type
const HEIC_NAME = /\.(heic|heif)$/i;

export interface ProcessedPhoto {
  sha256: string;
  takenAt?: string; // "YYYY:MM:DD hh:mm:ss" as written by the camera
  takenOffset?: string; // e.g. "+07:00"
  width: number;
  height: number;
  mime: 'image/webp' | 'image/jpeg';
  display: Blob;
  thumb: Blob;
}

export type PhotoErrorCode = 'too-large' | 'unsupported' | 'unreadable' | 'heic-failed';

export class PhotoError extends Error {
  constructor(public code: PhotoErrorCode) {
    super(code);
  }
}

let webpSupported: Promise<boolean> | undefined;

/** Safari cannot encode WebP from canvas: unsupported types silently come back as PNG. */
function canEncodeWebp(): Promise<boolean> {
  webpSupported ??= (async () => {
    const probe = new OffscreenCanvas(1, 1);
    probe.getContext('2d'); // convertToBlob throws on a canvas without a context
    return (await probe.convertToBlob({ type: 'image/webp' })).type === 'image/webp';
  })().catch((e) => {
    webpSupported = undefined; // do not cache a failure
    throw e;
  });
  return webpSupported;
}

/** Draws a picture again, no larger than `edge`, as WebP (JPEG on Safari). */
export async function encode(bitmap: ImageBitmap | OffscreenCanvas, edge: number, quality: number) {
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(bitmap.width * scale)),
    Math.max(1, Math.round(bitmap.height * scale)),
  );
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const webp = await canEncodeWebp();
  const blob = await canvas.convertToBlob(
    webp ? { type: 'image/webp', quality } : { type: 'image/jpeg', quality: 0.82 },
  );
  return { blob, width: canvas.width, height: canvas.height };
}

/** The two stored sizes, drawn again from pixels: nothing but the picture is in them. */
export async function toStored(bitmap: ImageBitmap) {
  const display = await encode(bitmap, DISPLAY_EDGE, 0.8);
  const thumb = await encode(bitmap, THUMB_EDGE, 0.75);
  return {
    width: display.width,
    height: display.height,
    mime: display.blob.type as ProcessedPhoto['mime'],
    display: display.blob,
    thumb: thumb.blob,
  };
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function decode(file: File, buffer: ArrayBuffer): Promise<ImageBitmap> {
  try {
    // Browsers apply EXIF orientation here; Safari also decodes HEIC natively.
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    if (!HEIC_NAME.test(file.name) && !/hei[cf]/.test(file.type))
      throw new PhotoError('unreadable');
  }
  try {
    const { decodeHeic } = await import('./heic');
    return await decodeHeic(buffer);
  } catch {
    throw new PhotoError('heic-failed');
  }
}

// Own function so the input buffer (up to 50 MB) is unreachable while encoding.
async function read(file: File) {
  const buffer = await file.arrayBuffer();
  const sha256 = hex(await crypto.subtle.digest('SHA-256', buffer));
  const date = await readCaptureDate(buffer);
  return { sha256, date, bitmap: await decode(file, buffer) };
}

export async function processPhoto(file: File): Promise<ProcessedPhoto> {
  if (file.size > MAX_INPUT_BYTES) throw new PhotoError('too-large');
  const typeOk = file.type ? ACCEPTED.test(file.type) : ACCEPTED_NAME.test(file.name);
  if (!typeOk && !HEIC_NAME.test(file.name)) throw new PhotoError('unsupported');

  const { sha256, date, bitmap } = await read(file);
  try {
    // shortcut: checked after decoding, so a bomb still costs one decode; read header sizes first if this bites
    if (bitmap.width * bitmap.height > MAX_PIXELS) throw new PhotoError('unsupported');
    return { sha256, ...date, ...(await toStored(bitmap)) };
  } finally {
    bitmap.close(); // frees the decoded pixels now (measured: ~130 MB less peak for 10 photos)
  }
}
