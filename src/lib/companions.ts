// How a travel companion looks in the app. Trips keep plain names; a look is stored under the name's key.
import type { CompanionColor } from './db/schema';

/** Pastels: ink text on each is at least 4.5:1 (tests/contrast.test.ts). */
export const COMPANION_COLORS: Record<CompanionColor, string> = {
  pink: '#ffb8c9',
  orange: '#ffc78f',
  yellow: '#ffe066',
  green: '#b5e8a8',
  mint: '#9fe6d4',
  blue: '#a9d8ff',
  purple: '#cdbcff',
  gray: '#dcd5e6',
};
export const COLOR_NAMES = Object.keys(COMPANION_COLORS) as CompanionColor[];

/** One key for "Mai", "mai" and " MAI "; '' for a name with nothing in it. */
export const companionKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** What stands in the circle without a photo: "M" for Mai, "ม" for เมย์ (not its leading vowel), a whole emoji. */
export function initialOf(name: string): string {
  const [first] = new Intl.Segmenter().segment(name.trim().replace(/^[เแโใไ](?=.)/u, ''));
  const g = first?.segment ?? '';
  return /\p{L}/u.test(g) ? Array.from(g)[0] : g;
}

/** Everyone starts with a colour of their own, the same on every page and device. */
export function defaultColor(key: string): CompanionColor {
  let h = 0;
  for (const c of key) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  return COLOR_NAMES[h % COLOR_NAMES.length];
}

/** Longest text allowed (about 15 KB of image); a 128 px picture is 3-8 KB. */
export const AVATAR_CHARS = 20_000;
const FORM = /^data:image\/(?:webp|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;

/** The image's bytes, or null when the text is not a JPEG/WebP data URL. */
export function avatarBytes(text: string): Uint8Array<ArrayBuffer> | null {
  const data = text.length <= AVATAR_CHARS ? FORM.exec(text)?.[1] : undefined;
  if (!data || data.length % 4) return null;
  return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
}

export const avatarType = (b: Uint8Array) => (b[0] === 0xff ? 'image/jpeg' : 'image/webp');
