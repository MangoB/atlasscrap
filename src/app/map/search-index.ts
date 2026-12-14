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
    .normalize('NFC');

/** Prefix matches first, then substring matches; both languages and the id. */
export function searchPlaces(places: readonly Place[], query: string, limit = 8): Place[] {
  const q = norm(query.trim());
  if (!q) return [];
  const scored: Array<[number, Place]> = [];
  for (const p of places) {
    const names = [norm(p.name_th), norm(p.name_en)];
    const score =
      norm(p.id) === q
        ? 0
        : names.some((n) => n.startsWith(q))
          ? 1
          : names.some((n) => n.includes(q))
            ? 2
            : -1;
    if (score >= 0) scored.push([score, p]);
  }
  return scored
    .toSorted((a, b) => a[0] - b[0] || a[1].name_en.localeCompare(b[1].name_en))
    .slice(0, limit)
    .map(([, p]) => p);
}
