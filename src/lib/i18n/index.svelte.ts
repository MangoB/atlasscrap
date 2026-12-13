import th from './th.json';
import en from './en.json';

export type Locale = 'th' | 'en';
export type MessageKey = keyof typeof th;

const dictionaries: Record<Locale, Record<MessageKey, string>> = { th, en };
const STORAGE_KEY = 'atlasscrap.locale';

function initialLocale(): Locale {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
  if (saved === 'th' || saved === 'en') return saved;
  return typeof navigator !== 'undefined' && navigator.language.startsWith('th') ? 'th' : 'en';
}

export const i18n = $state({ locale: initialLocale() });

export function setLocale(locale: Locale) {
  i18n.locale = locale;
  localStorage.setItem(STORAGE_KEY, locale);
  document.documentElement.lang = locale;
}

/** Translate a key; `{name}` placeholders are filled from params. */
export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
  return dictionaries[i18n.locale][key].replace(/\{(\w+)\}/g, (m, k) => String(params[k] ?? m));
}

/** Pick the name for the current locale from a geo feature's properties. */
export function placeName(p: { name_th: string; name_en: string }): string {
  return i18n.locale === 'th' ? p.name_th : p.name_en;
}
