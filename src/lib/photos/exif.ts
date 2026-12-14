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
  // Cameras write blanks like "    :  :     :  :  " or "0000:00:00 00:00:00" when the clock is unset.
  const match = (v: unknown, re: RegExp) => (typeof v === 'string' && re.test(v) ? v : undefined);
  const DATE =
    /^(?!0000)\d{4}:(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;
  const OFFSET = /^[+-]\d{2}:\d{2}$/;
  return {
    takenAt: match(exif?.DateTimeOriginal, DATE),
    takenOffset: match(exif?.OffsetTimeOriginal, OFFSET) ?? match(exif?.OffsetTime, OFFSET),
  };
}
