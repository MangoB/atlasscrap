// Writes public/THIRD_PARTY_LICENSES.txt: licence texts of every package bundled into the site
// (runtime dependencies, their dependencies, and Svelte's runtime). Run before each build.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
// node resolution by hand: some packages do not export ./package.json
function dirOf(name, from) {
  for (let d = from; ; d = dirname(d)) {
    const dir = join(d, 'node_modules', name);
    if (existsSync(join(dir, 'package.json'))) return dir;
    if (d === dirname(d)) throw new Error(`not found: ${name}`);
  }
}

const seen = new Map();
function walk(name, from, deep = true) {
  let dir;
  try {
    dir = dirOf(name, from);
  } catch {
    return; // optional or platform-only dependency that is not installed
  }
  if (seen.has(dir)) return;
  const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  seen.set(dir, meta);
  if (deep) for (const dep of Object.keys(meta.dependencies ?? {})) walk(dep, dir);
}
for (const dep of Object.keys(pkg.dependencies)) walk(dep, root);
// the service worker's runtime (scripts/sw.mjs)
for (const dep of ['precaching', 'routing', 'strategies', 'expiration', 'cacheable-response'])
  walk(`workbox-${dep}`, root);
walk('svelte', root, false); // its runtime only: its own dependencies are the compiler's

const out = [
  'Third-party software in AtlasScrap',
  '',
  'libheif-js is LGPL-3.0. It is shipped unmodified as separate files (heic-*.js, libheif-*.wasm)',
  'so it can be replaced. Source: https://github.com/catdad-experiments/libheif-js',
  '',
];
for (const [dir, meta] of [...seen].sort((a, b) => a[1].name.localeCompare(b[1].name))) {
  const files = readdirSync(dir).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f));
  out.push('='.repeat(72), `${meta.name} ${meta.version} (${meta.license ?? 'see below'})`);
  if (meta.repository) out.push(String(meta.repository.url ?? meta.repository));
  out.push('');
  for (const f of files) out.push(readFileSync(join(dir, f), 'utf8').trim(), '');
  if (!files.length) out.push(`(no licence file in the package; licence: ${meta.license})`, '');
}
const target = join(root, 'public', 'THIRD_PARTY_LICENSES.txt');
const text = out.join('\n') + '\n';
if (!existsSync(target) || readFileSync(target, 'utf8') !== text) writeFileSync(target, text);
console.log(`licences: ${seen.size} packages`);
