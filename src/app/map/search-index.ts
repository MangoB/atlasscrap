import registry from '../../lib/geo/registry.json';
import { loadLevel, WORLD_FILE } from '../../lib/geo/load';

export interface Place {
  id: string;
  parent: string | null; // ISO3 for a subdivision
  name_th: string;
  name_en: string;
}

let index: Promise<Place[]> | undefined;

/** Every searchable place: world areas plus subdivisions of countries we have data for. */
export function loadPlaces(): Promise<Place[]> {
  index ??= Promise.all([
    loadLevel(WORLD_FILE).then((l) => l.features.map((f) => ({ ...f.properties, parent: null }))),
    ...registry.countries.map((c) =>
      loadLevel(c.file).then((l) => l.features.map((f) => ({ ...f.properties, parent: c.iso3 }))),
    ),
  ])
    .then((lists) => lists.flat())
    .catch((e) => {
      index = undefined;
      throw e;
    });
  return index;
}

// Latin accents are ignored ("cote" finds Côte d'Ivoire); the range is Latin combining marks only, Thai marks stay.
const norm = (s: string) =>
  s
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’\-\s]/g, '') // "xian" finds Xi'an, "chaam" finds Cha-am
    .normalize('NFC');

export interface Alias {
  id: string; // the region the city or spot is in, e.g. CN-SC for Chengdu
  th: string[];
  en: string[];
}

/** A search result; via = the city or spot name that matched, when it is not the region's own name. */
export type Hit = Place & { via?: { th: string; en: string } };

let aliases: Promise<Alias[]> | undefined;

/** City and tourist-spot names that lead to their province (lazy: only search needs them). */
export function loadAliases(): Promise<Alias[]> {
  aliases ??= import('../../lib/geo/aliases.json').then(
    (m) => m.default as Alias[],
    (e) => {
      aliases = undefined; // retried on the next search
      throw e;
    },
  );
  return aliases;
}

const scoreOf = (names: string[], q: string) =>
  names.some((n) => n.startsWith(q)) ? 1 : names.some((n) => n.includes(q)) ? 2 : -1;

/**
 * Prefix matches first, then substring matches; both languages and the id. A city or spot name
 * (alias) ranks just below a region's own name of the same kind, so it never hides that region.
 */
export function searchPlaces(
  places: readonly Place[],
  query: string,
  limit = 8,
  extra: readonly Alias[] = [],
): Hit[] {
  const q = norm(query.trim());
  if (!q) return [];
  const best = new Map<string, [number, Hit]>();
  const add = (score: number, hit: Hit) => {
    const had = best.get(hit.id);
    if (score >= 0 && (!had || score < had[0])) best.set(hit.id, [score, hit]);
  };
  for (const p of places)
    add(norm(p.id) === q ? 0 : scoreOf([norm(p.name_th), norm(p.name_en)], q), p);
  if (extra.length) {
    const byId = new Map(places.map((p) => [p.id, p]));
    for (const a of extra) {
      const p = byId.get(a.id);
      if (!p) continue;
      const th = a.th.find((n) => norm(n).includes(q)) ?? a.th[0];
      const en = a.en.find((n) => norm(n).includes(q)) ?? a.en[0];
      const s = scoreOf([...a.th, ...a.en].map(norm), q);
      add(s < 0 ? s : s + 0.5, { ...p, via: { th, en } });
    }
  }
  return [...best.values()]
    .toSorted((a, b) => a[0] - b[0] || a[1].name_en.localeCompare(b[1].name_en))
    .slice(0, limit)
    .map(([, p]) => p);
}
