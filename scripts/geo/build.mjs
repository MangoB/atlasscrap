// Builds public/geo/*.topo.json from Natural Earth (public domain).
// Usage: npm run geo:build   (downloads sources into .cache/geo on first run)
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { geoCentroid } from 'd3-geo';
import mapshaper from 'mapshaper';

const NE_VERSION = 'v5.1.2';
const NE_BASE = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NE_VERSION}/geojson`;
const CACHE = new URL('../../.cache/geo/', import.meta.url);
const OUT = new URL('../../public/geo/', import.meta.url);

const registry = JSON.parse(
  await readFile(new URL('../../src/lib/geo/registry.json', import.meta.url)),
);
// Thai names are a reviewed snapshot (not Intl.DisplayNames) so builds don't depend on Node's ICU.
const namesTh = JSON.parse(await readFile(new URL('./names-th.json', import.meta.url)));
// Shorter English names where Natural Earth's NAME_EN is the long official form.
const NAMES_EN = { CHN: 'China', CYN: 'Northern Cyprus' };

// Admin-1 features that are not province-level divisions.
const EXCLUDE = new Set(['CN-X01~']);

// Natural Earth draws the Amami islands in Okinawa; they belong to Kagoshima.
const MOVE = [{ from: 'JP-47', to: 'JP-46', box: [128.3, 26.95, 130.5, 28.6] }];
// Far, tiny islands left out: they would stretch a prefecture's frame (and its photo) over open sea.
// Tokyo's islands south of 34 N (Mikurajima, Hachijojima, Ogasawara, Iwo, Minamitori); Daito and the uninhabited islets near 25.8 N (Okinawa).
const DROP = [
  { id: 'JP-13', box: [135, 20, 155, 34] },
  { id: 'JP-47', box: [130.6, 25, 132, 26.5] },
  { id: 'JP-47', box: [123.3, 25.5, 124.8, 26.1] },
];

async function source(name) {
  const file = new URL(`${name}.geojson`, CACHE);
  try {
    await access(file);
  } catch {
    console.log(`download ${name}`);
    const res = await fetch(`${NE_BASE}/${name}.geojson`);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(await readFile(file, 'utf8'));
}

function countryProps(p) {
  const id = p.ISO_A3_EH !== '-99' ? p.ISO_A3_EH : p.ADM0_A3;
  const name_en = NAMES_EN[id] ?? p.NAME_EN;
  return { id, name_en, name_th: namesTh[id] ?? name_en }; // missing Thai name fails geo:verify
}

// "Kōchi Prefecture" -> "Kochi": the spelling travellers use
const plainName = (s) =>
  s
    .replace(/ Prefecture$/, '')
    .normalize('NFD')
    .replace(/\u0304/g, '')
    .normalize('NFC');

function subdivisionProps(p) {
  const name_en = plainName(p.name_en);
  return { id: p.iso_3166_2, name_en, name_th: namesTh[p.iso_3166_2] ?? name_en };
}

/** Moves and drops whole polygons (islands) by the box their centre falls in. */
function fixIslands(features) {
  const inBox = (polygon, [w, s, e, n]) => {
    const [x, y] = geoCentroid({ type: 'Polygon', coordinates: polygon });
    return x >= w && x <= e && y >= s && y <= n;
  };
  const parts = new Map(
    features.map((f) => [
      f.properties.id,
      f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : [...f.geometry.coordinates],
    ]),
  );
  for (const { id, from = id, to, box } of [...MOVE, ...DROP]) {
    const all = parts.get(from);
    if (!all) continue;
    const hit = all.filter((p) => inBox(p, box));
    if (!hit.length) throw new Error(`${from}: no island in ${box}`); // the source data changed
    parts.set(
      from,
      all.filter((p) => !hit.includes(p)),
    );
    if (to) parts.get(to).push(...hit);
  }
  return features.map((f) => ({
    ...f,
    geometry: { type: 'MultiPolygon', coordinates: parts.get(f.properties.id) },
  }));
}

async function write(name, geojson, simplify) {
  const cmd =
    `-i in.json -simplify ${simplify} weighted keep-shapes -clean ` +
    `-dissolve id copy-fields=name_en,name_th ` +
    `-rename-layers regions ` +
    `-o ${name}.topo.json format=topojson quantization=100000`;
  const out = await mapshaper.applyCommands(cmd, { 'in.json': geojson });
  const body = out[`${name}.topo.json`];
  await writeFile(new URL(`${name}.topo.json`, OUT), body);
  console.log(`${name}.topo.json ${(body.length / 1024).toFixed(0)} KB`);
}

const collection = (features) => ({ type: 'FeatureCollection', features });

await mkdir(CACHE, { recursive: true });
await mkdir(OUT, { recursive: true });

const world = await source('ne_50m_admin_0_countries');
await write(
  'world',
  collection(world.features.map((f) => ({ ...f, properties: countryProps(f.properties) }))),
  '25%',
);

const admin1 = await source('ne_10m_admin_1_states_provinces');
for (const c of registry.countries) {
  const features = admin1.features
    .filter((f) => f.properties.adm0_a3 === c.iso3 && !EXCLUDE.has(f.properties.iso_3166_2))
    .map((f) => ({ ...f, properties: subdivisionProps(f.properties) }));
  const fixed = fixIslands(features);
  await write(c.iso3, collection(fixed), '20%');
  await write(`${c.iso3}.hi`, collection(fixed), '40%');
}

const { idsSource, IDS_FILE } = await import('./ids.mjs');
await writeFile(IDS_FILE, await idsSource());
console.log('src/lib/geo/ids.ts');
