import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMPANION_COLORS } from '../src/lib/companions';

// WCAG 2.2 contrast of the palette in global.css: text 4.5:1 (AA), map states and controls 3:1.
const css = readFileSync('src/app/global.css', 'utf8');
const color = (name: string) => {
  const hex = css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`))?.[1];
  if (!hex) throw new Error(`--${name} is not a hex colour`);
  return hex;
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(color(a)), luminance(color(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

it.each(Object.entries(COMPANION_COLORS))(
  'ink on the companion colour %s is at least 4.5',
  (_, c) =>
    expect((luminance(c) + 0.05) / (luminance(color('ink')) + 0.05)).toBeGreaterThanOrEqual(4.5),
);

describe('palette contrast', () => {
  it.each([
    ['ink', 'surface'],
    ['ink', 'canvas'],
    ['muted', 'surface'],
    ['muted', 'canvas'],
    ['on-primary', 'primary'],
    ['on-primary', 'danger'],
    ['danger', 'surface'],
    ['ink', 'chip-visited'],
    ['ink', 'chip-lived'],
    ['ink', 'chip-want'],
  ])('text %s on %s is at least 4.5', (a, b) => expect(ratio(a, b)).toBeGreaterThanOrEqual(4.5));

  it.each([
    ['map-visited', 'map-none'],
    ['map-visited', 'map-water'],
    ['map-lived', 'map-none'],
    ['map-lived', 'map-water'],
    ['map-want-stripe', 'map-none'],
    ['map-want-stripe', 'map-want'],
    ['map-country-border', 'map-none'],
    ['map-country-border', 'map-water'],
    ['control-border', 'surface'],
  ])('graphic %s next to %s is at least 3', (a, b) =>
    expect(ratio(a, b)).toBeGreaterThanOrEqual(3),
  );
});
