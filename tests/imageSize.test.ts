import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { imageSize } from '../src/lib/backup/imageSize';

const riff = (chunk: string, body: number[]) => {
  const b = new Uint8Array(30 + 10);
  b.set(
    [...'RIFF'].map((c) => c.charCodeAt(0)),
    0,
  );
  b.set(
    [...'WEBP'].map((c) => c.charCodeAt(0)),
    8,
  );
  b.set(
    [...chunk].map((c) => c.charCodeAt(0)),
    12,
  );
  b.set(body, 20);
  return b;
};

it('reads WebP VP8, VP8L and VP8X headers', () => {
  // VP8: frame tag, start code, 14-bit width/height
  expect(imageSize(riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x00, 0x02, 0x80, 0x01]))).toEqual({
    width: 512,
    height: 384,
  });
  // VP8L: 0x2f, then (w-1) | (h-1) << 14 in 28 bits: 16000 x 16000
  const bits = 15999 | (15999 << 14);
  expect(
    imageSize(riff('VP8L', [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, bits >>> 24])),
  ).toEqual({ width: 16000, height: 16000 });
  // VP8X: flags, then 24-bit (w-1), (h-1)
  expect(imageSize(riff('VP8X', [0, 0, 0, 0, 0xff, 0x07, 0, 0x7f, 0x05, 0]))).toEqual({
    width: 2048,
    height: 1408,
  });
  expect(imageSize(riff('XXXX', []))).toBeNull();
});

it('reads a real JPEG frame header and refuses other bytes', () => {
  // fixture: stored as 4032x3024 with orientation 6 (the header has the stored size)
  expect(imageSize(new Uint8Array(readFileSync('tests/fixtures/gps-rotated.jpg')))).toEqual({
    width: 4032,
    height: 3024,
  });
  expect(
    imageSize(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')),
  ).toBeNull();
  expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
});
