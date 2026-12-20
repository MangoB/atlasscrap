import th from './th.json';
import en from './en.json';

export type Locale = 'th' | 'en';
export type MessageKey = keyof typeof th;

const dictionaries: Record<Locale, Record<MessageKey, string>> = { th, en };
const STORAGE_KEY = 'atlasscrap.locale';

function readSavedLocale(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    // storage blocked (cookies disabled, sandbox): even reading `localStorage` throws
    return null;
  }
}

function initialLocale(): Locale {
  const saved = readSavedLocale();
  if (saved === 'th' || saved === 'en') return saved;
  return typeof navigator !== 'undefined' && navigator.language.startsWith('th') ? 'th' : 'en';
}

export const i18n = $state({ locale: initialLocale() });
if (typeof document !== 'undefined') document.documentElement.lang = i18n.locale;

export function setLocale(locale: Locale) {
  i18n.locale = locale;
  document.documentElement.lang = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // storage blocked: the choice lasts for this page view only
  }
}

/** Translate a key; `{name}` placeholders are filled from params. */
export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
  return tIn(i18n.locale, key, params);
}

/** Translate into a given language (a share image can be in the other language than the app). */
export function tIn(
  locale: Locale,
  key: MessageKey,
  params: Record<string, string | number> = {},
): string {
  return dictionaries[locale][key].replace(/\{(\w+)\}/g, (m, k) => String(params[k] ?? m));
}

/** Pick the name for the current locale from a geo feature's properties. */
export function placeName(p: { name_th: string; name_en: string }): string {
  return i18n.locale === 'th' ? p.name_th : p.name_en;
}
