import { describe, expect, it } from 'vitest';
import th from '../src/lib/i18n/th.json';
import en from '../src/lib/i18n/en.json';

describe('i18n dictionaries', () => {
  it('have the same keys in Thai and English', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(th).sort());
  });
});
