// Draws the app icons in public/icons from the mascot (run by hand when the mascot changes).
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';

const css = readFileSync('src/app/global.css', 'utf8').match(/:root\s*{[^}]*}/)[0];
const src = readFileSync('src/app/components/Mascot.svelte', 'utf8')
  .replace('<script lang="ts">', '<script>')
  .replace(/}: {[^}]*} = \$props\(\);/, '} = $props();');
const { js, css: style } = compile(src, { generate: 'server' });
// the component's module resolves "svelte" from this folder
const tmp = new URL('./.mascot.mjs', import.meta.url);
writeFileSync(tmp, js.code);
const { default: Mascot } = await import(tmp.href);
const svg = render(Mascot, { props: { variant: 'idle', size: 64 } }).body;
(await import('node:fs')).unlinkSync(tmp);

const browser = await chromium.launch();
const page = await browser.newPage();
// [file, size, share of the height the mascot takes, corner radius]
for (const [file, size, fill, radius] of [
  ['icon-192.png', 192, 0.82, 0.22],
  ['icon-512.png', 512, 0.82, 0.22],
  ['maskable-512.png', 512, 0.62, 0], // safe zone: the middle 80 % circle
  ['apple-touch-icon.png', 180, 0.76, 0],
  ['favicon-48.png', 48, 0.96, 0.22],
]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>${css}${style.code}
    html, body { margin: 0; background: transparent }
    div { width: ${size}px; height: ${size}px; display: grid; place-items: center;
      background: var(--map-water); border-radius: ${size * radius}px }
    svg { height: ${size * fill}px; width: auto }</style><div>${svg}</div>`);
  await page.screenshot({ path: `public/icons/${file}`, omitBackground: true });
}
await browser.close();
