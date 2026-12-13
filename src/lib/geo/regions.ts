import registry from './registry.json';
import { SUBDIVISION_IDS, WORLD_IDS } from './ids';

const KNOWN = new Set([...WORLD_IDS, ...Object.values(SUBDIVISION_IDS).flat()]);
const ISO3_BY_ISO2 = new Map(registry.countries.map((c) => [c.iso2, c.iso3]));

// ISO 3166-1 alpha-3 (or Natural Earth ADM0_A3) / ISO 3166-2 shapes; Natural Earth adds a few with "~".
const ID_PATTERN = /^(?:[A-Z]{3}|[A-Z]{2}-[A-Z0-9]{1,3}~?)$/;

/** Well-formed region id. Unknown but well-formed ids are kept (data from other map versions). */
export const isRegionId = (id: string) => ID_PATTERN.test(id);

/** Id present in the current maps. */
export const isKnownRegion = (id: string) => KNOWN.has(id);

/** Country (ISO3) of a subdivision id, or null for a country-level id. */
export function parentOf(regionId: string): string | null {
  const dash = regionId.indexOf('-');
  if (dash < 0) return null;
  return ISO3_BY_ISO2.get(regionId.slice(0, dash)) ?? regionId.slice(0, dash);
}
