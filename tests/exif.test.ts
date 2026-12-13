import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readCaptureDate } from '../src/lib/photos/exif';

const fixture = (name: string) => new Uint8Array(readFileSync(`tests/fixtures/${name}`));

describe('readCaptureDate', () => {
  it('reads the camera date and offset from a JPEG', async () => {
    expect(await readCaptureDate(fixture('gps-rotated.jpg'))).toEqual({
      takenAt: '2024:03:10 14:23:45',
      takenOffset: '+07:00',
    });
  });
  it('returns no date instead of failing for unreadable EXIF', async () => {
    expect(await readCaptureDate(fixture('gps.heic'))).toEqual({});
    expect(await readCaptureDate(fixture('not-an-image.jpg'))).toEqual({});
  });
});
