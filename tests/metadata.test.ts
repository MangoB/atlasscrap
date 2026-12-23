import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stripMetadata } from '../src/lib/photos/metadata';
import { imageSize } from '../src/lib/backup/imageSize';

const bytes = (...parts: (string | number[] | Uint8Array)[]) =>
  new Uint8Array(
    parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : [...p])),
  );
const text = (b: Uint8Array | null) => Buffer.from(b!).toString('latin1');
const seg = (m: number, data: Uint8Array) =>
  bytes([0xff, m, (data.length + 2) >> 8, (data.length + 2) & 255], data);
// EXIF with one IFD0 entry: orientation (little endian)
const tiff = (o: number) =>
  bytes('II', [42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, o, 0, 0, 0, 0, 0, 0, 0]);
const exif = (o: number) => seg(0xe1, bytes('Exif\0\0', tiff(o)));

const SOI = [0xff, 0xd8];
const JFIF = seg(0xe0, bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]));
const ICC = seg(0xe2, bytes('ICC_PROFILE\0', [1, 1, 9, 9]));
const ADOBE = seg(0xee, bytes('Adobe', [0, 100, 0, 0, 0, 0, 1]));
const DQT = seg(0xdb, bytes([0, 1, 2]));
const SOF = seg(0xc0, bytes([8, 0, 3, 0, 4, 1, 1, 0x11, 0]));
const SCAN = bytes(seg(0xda, bytes([1, 1, 0, 0, 63, 0])), [5, 0xff, 0, 6, 0xff, 0xd0, 7]);
const EOI = [0xff, 0xd9];

describe('stripMetadata: JPEG', () => {
  it('keeps a clean picture byte for byte, colour profile included', () => {
    const jpeg = bytes(SOI, JFIF, ICC, ADOBE, DQT, SOF, SCAN, DQT, SCAN, EOI); // two scans
    expect(stripMetadata(jpeg)).toEqual(jpeg);
  });
  it('drops EXIF, XMP, comments, maker data, between scans and after the end', () => {
    const jpeg = bytes(
      SOI,
      JFIF,
      exif(1),
      seg(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0SECRET')),
      seg(0xed, bytes('Photoshop SECRET')),
      seg(0xe2, bytes('MPF\0SECRET')),
      seg(0xe0, bytes('JFXX\0SECRET')),
      seg(0xdc, bytes('Exif\0\0SECRET')),
      DQT,
      SOF,
      SCAN,
      seg(0xfe, bytes('SECRET')),
      SCAN,
      EOI,
      'SECRET',
    );
    expect(stripMetadata(jpeg)).toEqual(bytes(SOI, JFIF, DQT, SOF, SCAN, SCAN, EOI));
  });
  it('asks to redraw a picture that relies on an EXIF rotation, or is oddly built', () => {
    expect(stripMetadata(bytes(SOI, exif(6), DQT, SOF, SCAN, EOI))).toBeNull();
    expect(stripMetadata(bytes(SOI, DQT, [1, 2, 3, 4, 5], EOI))).toBeNull();
    expect(stripMetadata(bytes(SOI, [0xff, 0xe1, 0xff, 0xff, 1, 2]))).toBeNull(); // runs past the end
    expect(
      stripMetadata(new Uint8Array(readFileSync('tests/fixtures/gps-rotated.jpg'))),
    ).toBeNull();
  });
});

describe('stripMetadata: WebP', () => {
  const chunk = (name: string, data: Uint8Array) =>
    bytes(name, [data.length & 255, data.length >> 8, 0, 0], data, data.length % 2 ? [0] : []);
  const riff = (...chunks: Uint8Array[]) => chunk('RIFF', bytes('WEBP', ...chunks));
  const head = (flags: number) => chunk('VP8X', bytes([flags, 0, 0, 0, 3, 0, 0, 2, 0, 0]));
  const pic = chunk('VP8 ', bytes([1, 2, 3]));

  it('keeps a clean picture byte for byte', () => {
    for (const w of [
      riff(pic),
      riff(head(0x30), chunk('ICCP', bytes([7])), chunk('ALPH', bytes([8])), pic),
    ])
      expect(stripMetadata(w)).toEqual(w);
  });
  it('drops EXIF, XMP, unknown chunks and trailing data, and fixes flags and size', () => {
    const dirty = bytes(
      riff(
        head(0x2c),
        pic,
        chunk('EXIF', tiff(1)),
        chunk('XMP ', bytes('SECRET')),
        chunk('abcd', bytes('SECRET')),
      ),
      'SECRET',
    );
    const out = stripMetadata(dirty);
    expect(out).toEqual(riff(head(0x20), pic));
    expect(text(out)).not.toContain('SECRET');
    expect(imageSize(out!)).toEqual({ width: 4, height: 3 });
  });
  it('asks to redraw when turned by EXIF, animated or cut off', () => {
    expect(stripMetadata(riff(head(8), pic, chunk('EXIF', tiff(3))))).toBeNull();
    expect(stripMetadata(riff(head(8), pic, chunk('EXIF', bytes('Exif\0\0', tiff(3)))))).toBeNull();
    expect(stripMetadata(riff(head(2), chunk('ANIM', bytes([0])), pic))).toBeNull();
    expect(stripMetadata(riff(pic).slice(0, -2))).toBeNull();
  });
});
