// A companion's small round photo. Kept as text inside its row, so a backup carries it like the name.
import { AVATAR_CHARS, avatarType } from '../companions';
import { imageSize } from '../backup/imageSize';
import { maskRect, type Bounds, type MaskPose } from '../mask/math';
import { stripMetadata } from './metadata';
import { encode } from './process';

export const AVATAR_EDGE = 128;

/** Trust boundary: a real, small JPEG/WebP without EXIF or anything else, as text; null if it is not. */
export function cleanAvatar(bytes: Uint8Array | null): string | null {
  const clean = bytes && imageSize(bytes) && stripMetadata(bytes);
  const size = clean && imageSize(clean); // again: cleaning can leave a damaged file without a picture
  if (!size || !size.width || !size.height || Math.max(size.width, size.height) > AVATAR_EDGE)
    return null;
  const text = `data:${avatarType(clean)};base64,${btoa(String.fromCharCode(...clean))}`;
  return text.length <= AVATAR_CHARS ? text : null;
}

/** The part of a photo that `pose` puts in the frame, as a stored avatar. */
export async function makeAvatar(photo: Blob, pose: MaskPose): Promise<string> {
  const bitmap = await createImageBitmap(photo);
  try {
    const frame: Bounds = [
      [0, 0],
      [AVATAR_EDGE, AVATAR_EDGE],
    ];
    const at = maskRect(frame, { w: bitmap.width, h: bitmap.height }, pose)!;
    const canvas = new OffscreenCanvas(AVATAR_EDGE, AVATAR_EDGE);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff'; // behind a see-through photo
    ctx.fillRect(0, 0, AVATAR_EDGE, AVATAR_EDGE);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, at.x, at.y, at.w, at.h);
    const { blob } = await encode(canvas, AVATAR_EDGE, 0.85);
    const text = cleanAvatar(new Uint8Array(await blob.arrayBuffer()));
    if (!text) throw new Error('avatar could not be made');
    return text;
  } finally {
    bitmap.close();
  }
}
