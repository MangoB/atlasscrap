// Writes dist/sw.js after the Vite build: the whole app works offline after the first visit.
import { hash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { generateSW } from 'workbox-build';

const headers = hash('sha256', readFileSync('public/_headers'));

const { count, size, warnings } = await generateSW({
  globDirectory: 'dist',
  globPatterns: ['**/*.{html,js,css,woff2,json}'],
  globIgnores: process.env.E2E === '1' ? ['e2e/**', 'assets/photos-*.js'] : [], // test-only pages
  swDest: 'dist/sw.js',
  inlineWorkboxRuntime: true,
  sourcemap: false,
  dontCacheBustURLsMatching: /^assets\//, // hashed names
  cleanupOutdatedCaches: true,
  // the first visit works offline at once; an update still waits for the user (src/app/pwa.svelte.ts)
  clientsClaim: true,
  skipWaiting: false,
  // only the app itself: /THIRD_PARTY_LICENSES.txt and unknown paths go to the network
  navigateFallback: '/index.html',
  navigateFallbackAllowlist: [/^\/(\?.*)?$/],
  manifestTransforms: [
    (manifest) => ({
      manifest: manifest.map((e) => ({
        ...e,
        // the server answers a missing file with index.html and 200: during a deploy that could be
        // kept for good in place of a script. A wrong file now fails the install, which is retried.
        integrity: `sha384-${hash('sha384', readFileSync(`dist/${e.url}`), 'base64')}`,
        // a cached page or worker keeps the CSP it was served with, so new headers must refetch it
        ...(/\.html$|\.worker-/.test(e.url) && {
          revision: hash('sha256', `${e.revision}${headers}`).slice(0, 32),
        }),
      })),
      warnings: [],
    }),
  ],
  runtimeCaching: [
    {
      // the HEIC decoder (1.4 MB) is kept once a HEIC photo needed it. A missing file answers with
      // index.html and status 200 (single-page fallback), which must never be kept as wasm.
      urlPattern: /\/assets\/.*\.wasm$/,
      handler: 'CacheFirst',
      options: {
        cacheName: 'wasm',
        expiration: { maxEntries: 2 },
        cacheableResponse: { statuses: [200], headers: { 'content-type': 'application/wasm' } },
      },
    },
  ],
});
for (const w of warnings) console.warn(w);
if (warnings.length) process.exit(1); // e.g. a file over the size limit would be missing offline
console.log(`sw.js: ${count} files, ${(size / 1024 / 1024).toFixed(1)} MB offline`);
