import { parse } from 'exifr/dist/lite.esm.mjs';

// Only the capture date is read; GPS and everything else is skipped (and never stored).
const OPTIONS = {
  gps: false,
  interop: false,
  exif: { pick: ['DateTimeOriginal', 'OffsetTimeOriginal', 'OffsetTime'] },
  reviveValues: false, // keep the camera's local time string; a Date would shift by the device time zone
};

export interface CaptureDate {
  takenAt?: string; // "YYYY:MM:DD hh:mm:ss" as written by the camera
  takenOffset?: string; // e.g. "+07:00"
}

/**
 * shortcut: exifr reads HEIC written by Apple devices but not by libheif-based writers
 * (e.g. some Android/desktop tools); those photos simply get no capture date.
 */
export async function readCaptureDate(buffer: ArrayBuffer | Uint8Array): Promise<CaptureDate> {
  const exif = await parse(buffer, OPTIONS).catch(() => undefined);
  const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
  return {
    takenAt: text(exif?.DateTimeOriginal),
    takenOffset: text(exif?.OffsetTimeOriginal) ?? text(exif?.OffsetTime),
  };
}
