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
  it('drops blank or malformed camera dates', async () => {
    // Same JPEG with the date bytes overwritten in place (EXIF lengths unchanged).
    const patch = (from: string, to: string) => {
      const bytes = fixture('gps-rotated.jpg');
      const text = new TextDecoder('latin1').decode(bytes);
      for (let i = text.indexOf(from); i >= 0; i = text.indexOf(from, i + 1))
        bytes.set(new TextEncoder().encode(to), i);
      return bytes;
    };
    expect(
      (await readCaptureDate(patch('2024:03:10 14:23:45', '    :  :     :  :  '))).takenAt,
    ).toBeUndefined();
    expect(
      (await readCaptureDate(patch('2024:03:10 14:23:45', '0000:00:00 00:00:00'))).takenAt,
    ).toBeUndefined();
    expect((await readCaptureDate(patch('+07:00', 'xx:yy '))).takenOffset).toBeUndefined();
  });
});
