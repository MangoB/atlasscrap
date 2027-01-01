import { countryEntry } from '../lib/geo/load';
import { isRegionId } from '../lib/geo/regions';

export type Route =
  | { name: 'map'; country: string | null; region: string | null }
  | { name: 'trip'; id: string | null; regions: string[] }
  | { name: 'album'; id: string }
  | { name: 'settings' }
  | { name: 'stats'; tab: StatsTab };

export type StatsTab = 'overview' | 'book' | 'timeline';
const TABS: StatsTab[] = ['overview', 'book', 'timeline'];

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return '';
  }
};
const TRIP_ID = /^[0-9a-f-]{1,64}$/;
const regionOrNull = (s: string | null) => (s && isRegionId(s) ? s : null);

/**
 * Parse a location hash such as `#/map/THA?r=TH-50` into a route. Hash input is untrusted:
 * only ids of the expected shape get through, unknown values fall back to the world map.
 */
export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const q = raw.indexOf('?');
  const path = q < 0 ? raw : raw.slice(0, q);
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once, never mutated
  const params = new URLSearchParams(q < 0 ? '' : raw.slice(q + 1));
  const parts = path.split('/').filter(Boolean).map(decode);
  if (parts[0] === 'trip') {
    const id = parts[1] && TRIP_ID.test(parts[1]) ? parts[1] : null;
    if (parts[2] === 'album')
      return id ? { name: 'album', id } : { name: 'map', country: null, region: null };
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- local dedupe, not state
    const regions = [...new Set((params.get('regions') ?? '').split(','))].filter(isRegionId);
    return { name: 'trip', id, regions };
  }
  if (parts[0] === 'settings') return { name: 'settings' };
  if (parts[0] === 'stats') {
    const tab = TABS.find((x) => x === params.get('tab')) ?? 'overview';
    return { name: 'stats', tab };
  }
  const country = parts[0] === 'map' && countryEntry(parts[1] ?? null) ? parts[1] : null;
  return { name: 'map', country, region: regionOrNull(params.get('r')) };
}

export function mapHash(country: string | null, region: string | null = null): string {
  const c = country ? `/${encodeURIComponent(country)}` : '';
  return `#/map${c}${region ? `?r=${encodeURIComponent(region)}` : ''}`;
}

export const router = $state({
  route: parseHash(typeof location === 'undefined' ? '' : location.hash),
  visit: 0, // counts hash navigations, so the same "new trip" link opens a fresh page
});

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    router.route = parseHash(location.hash);
    router.visit++;
  });
}

export function navigate(hash: string) {
  if (location.hash !== hash) location.hash = hash;
}
