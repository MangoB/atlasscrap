// Checks the built TopoJSON against the registry: counts, ids, names.
import { readFile } from 'node:fs/promises';
import { feature, merge } from 'topojson-client';
import { geoContains } from 'd3-geo';

const root = new URL('../../', import.meta.url);
const registry = JSON.parse(await readFile(new URL('src/lib/geo/registry.json', root)));
const errors = [];

// Islands that over-simplification tends to drop: [lon, lat] inside the named region.
const ISLANDS = {
  'TH-83': [98.34, 7.95], // Phuket
  'TH-81': [99.06, 7.58], // Ko Lanta
  'TH-84': [100.0, 9.5], // Ko Samui
  'CN-HI': [109.7, 19.2], // Hainan
  'JP-47': [127.8, 26.35], // Okinawa main island
  'JP-46': [129.4, 28.3], // Amami Oshima (drawn in Okinawa by the source)
};

async function load(file) {
  const topo = JSON.parse(await readFile(new URL(`public/${file}`, root)));
  return { topo, features: feature(topo, topo.objects.regions).features };
}

function checkGeometry(file, topo, features) {
  for (const [id, point] of Object.entries(ISLANDS)) {
    const f = features.find((x) => x.properties.id === id);
    if (f && !geoContains(f, point)) errors.push(`${file}: island in ${id} lost by simplification`);
  }
  // Provinces must tile the country: merging them leaves no holes (gaps/slivers).
  const holes = merge(topo, topo.objects.regions.geometries).coordinates.reduce(
    (n, polygon) => n + polygon.length - 1,
    0,
  );
  if (holes) errors.push(`${file}: ${holes} hole(s) between regions`);
}

function checkNames(file, features) {
  const ids = new Set();
  for (const f of features) {
    const { id, name_en, name_th } = f.properties;
    if (!id) errors.push(`${file}: feature without id`);
    if (ids.has(id)) errors.push(`${file}: duplicate id ${id}`);
    if (id) ids.add(id);
    if (!name_en || !name_th) errors.push(`${file}: ${id} missing name`);
    if (name_th === name_en) errors.push(`${file}: ${id} has no Thai name`);
  }
  return ids;
}

const world = await load(registry.world.file);
const worldIds = checkNames(registry.world.file, world.features);
for (const id of ['THA', 'CHN', 'TWN', 'HKG', 'MAC']) {
  if (!worldIds.has(id)) errors.push(`world: missing ${id}`);
}

for (const c of registry.countries) {
  const inWorld = world.features.find((f) => f.properties.id === c.iso3)?.properties;
  if (!inWorld) errors.push(`world: missing ${c.iso3}`);
  else if (inWorld.name_th !== c.name.th || inWorld.name_en !== c.name.en)
    errors.push(`registry: ${c.iso3} name differs from the world map`);
  for (const file of [c.file, c.hiFile]) {
    const { topo, features } = await load(file);
    const ids = checkNames(file, features);
    checkGeometry(file, topo, features);
    if (ids.size !== c.total) errors.push(`${file}: ${ids.size} features, expected ${c.total}`);
    const prefix = `${c.iso2}-`;
    for (const id of ids) if (!id.startsWith(prefix)) errors.push(`${file}: unexpected id ${id}`);
  }
}

const { idsSource, IDS_FILE } = await import('./ids.mjs');
const committed = await readFile(IDS_FILE, 'utf8').catch(() => '');
if (committed !== (await idsSource()))
  errors.push('src/lib/geo/ids.ts is out of date: run npm run geo:build');

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(
  `ok: world ${worldIds.size} areas, ${registry.countries.map((c) => `${c.iso3} ${c.total}`).join(', ')}`,
);
