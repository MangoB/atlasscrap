// Builds public/geo/*.topo.json from Natural Earth (public domain).
// Usage: npm run geo:build   (downloads sources into .cache/geo on first run)
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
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

function subdivisionProps(p) {
  return { id: p.iso_3166_2, name_en: p.name_en, name_th: namesTh[p.iso_3166_2] ?? p.name_en };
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
  await write(c.iso3, collection(features), '20%');
  await write(`${c.iso3}.hi`, collection(features), '40%');
}

const { idsSource, IDS_FILE } = await import('./ids.mjs');
await writeFile(IDS_FILE, await idsSource());
console.log('src/lib/geo/ids.ts');
