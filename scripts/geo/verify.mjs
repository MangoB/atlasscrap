// Checks the built TopoJSON against the registry: counts, ids, names.
import { readFile } from 'node:fs/promises';
import { feature } from 'topojson-client';

const root = new URL('../../', import.meta.url);
const registry = JSON.parse(await readFile(new URL('src/lib/geo/registry.json', root)));
const errors = [];

async function load(file) {
  const topo = JSON.parse(await readFile(new URL(`public/${file}`, root)));
  return feature(topo, topo.objects[Object.keys(topo.objects)[0]]).features;
}

function checkNames(file, features) {
  const ids = new Set();
  for (const f of features) {
    const { id, name_en, name_th } = f.properties;
    if (!id) errors.push(`${file}: feature without id`);
    if (ids.has(id)) errors.push(`${file}: duplicate id ${id}`);
    ids.add(id);
    if (!name_en || !name_th) errors.push(`${file}: ${id} missing name`);
    if (name_th === name_en) errors.push(`${file}: ${id} has no Thai name`);
  }
  return ids;
}

const worldIds = checkNames(registry.world.file, await load(registry.world.file));
for (const id of ['THA', 'CHN', 'TWN', 'HKG', 'MAC']) {
  if (!worldIds.has(id)) errors.push(`world: missing ${id}`);
}

for (const c of registry.countries) {
  if (!worldIds.has(c.iso3)) errors.push(`world: missing ${c.iso3}`);
  for (const file of [c.file, c.hiFile]) {
    const ids = checkNames(file, await load(file));
    if (ids.size !== c.total) errors.push(`${file}: ${ids.size} features, expected ${c.total}`);
    const prefix = `${c.iso2}-`;
    for (const id of ids) if (!id.startsWith(prefix)) errors.push(`${file}: unexpected id ${id}`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(
  `ok: world ${worldIds.size} areas, ${registry.countries.map((c) => `${c.iso3} ${c.total}`).join(', ')}`,
);
