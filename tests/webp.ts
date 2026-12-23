// minimal WebP: a VP8X chunk saying w x h, and the tag in an ALPH chunk
export const webpOf = (w: number, h: number, tag = '') => {
  const chunk = (name: string, data: number[]) => [
    ...[...name].map((c) => c.charCodeAt(0)),
    ...[0, 8, 16, 24].map((s) => (data.length >> s) & 255),
    ...data,
    ...(data.length % 2 ? [0] : []),
  ];
  const u24 = (n: number) => [n & 255, (n >> 8) & 255, n >> 16];
  const body = [
    ...[...'WEBP'].map((c) => c.charCodeAt(0)),
    ...chunk('VP8X', [0, 0, 0, 0, ...u24(w - 1), ...u24(h - 1)]),
    ...chunk('ALPH', [...new TextEncoder().encode(tag)]),
  ];
  return new Blob([new Uint8Array(chunk('RIFF', body))], { type: 'image/webp' });
};
