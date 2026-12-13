export type Route =
  | { name: 'map'; country: string | null; region: string | null }
  | { name: 'trip'; id: string | null; regions: string[] }
  | { name: 'settings' };

/** Parse a location hash such as `#/map/THA?r=TH-50` into a route. Unknown hashes go to the map. */
export function parseHash(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once, never mutated
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'trip') {
    const id = parts[1] && parts[1] !== 'new' ? parts[1] : null;
    const regions = (params.get('regions') ?? '').split(',').filter(Boolean);
    return { name: 'trip', id, regions };
  }
  if (parts[0] === 'settings') return { name: 'settings' };
  return {
    name: 'map',
    country: parts[0] === 'map' ? (parts[1] ?? null) : null,
    region: params.get('r'),
  };
}

export function mapHash(country: string | null, region: string | null = null): string {
  return `#/map${country ? `/${country}` : ''}${region ? `?r=${encodeURIComponent(region)}` : ''}`;
}

export const router = $state({
  route: parseHash(typeof location === 'undefined' ? '' : location.hash),
});

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    router.route = parseHash(location.hash);
  });
}

export function navigate(hash: string) {
  if (location.hash !== hash) location.hash = hash;
}
