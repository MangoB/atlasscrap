import { describe, expect, it } from 'vitest';
import { shareFileName } from '../src/lib/share/render';

describe('shareFileName', () => {
  it('is ASCII with size, year and type, no names', () => {
    expect(shareFileName('story', null, 'png')).toBe('atlasscrap-story-all.png');
    expect(shareFileName('square', 2024, 'jpeg')).toBe('atlasscrap-square-2024.jpg');
  });
});
