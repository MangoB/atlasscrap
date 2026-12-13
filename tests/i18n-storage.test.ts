import { afterEach, describe, expect, it, vi } from 'vitest';

describe('i18n with blocked storage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('falls back to the browser language and still switches locale', async () => {
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    vi.stubGlobal('localStorage', {
      getItem: blocked,
      setItem: blocked,
    });
    vi.stubGlobal('navigator', { language: 'th-TH' });
    vi.stubGlobal('document', { documentElement: { lang: '' } });

    const { i18n, setLocale } = await import('../src/lib/i18n/index.svelte');
    expect(i18n.locale).toBe('th');
    expect(document.documentElement.lang).toBe('th');

    setLocale('en');
    expect(i18n.locale).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});
