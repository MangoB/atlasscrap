import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// E2E=1 adds test-only pages (e2e/lab) to the build; production builds never contain them.
const e2e = process.env.E2E === '1';

export default defineConfig({
  plugins: [svelte()],
  // ES workers keep dynamic imports as separate chunks, so libheif loads only for HEIC files.
  worker: { format: 'es' },
  build: e2e
    ? { rollupOptions: { input: { main: 'index.html', photos: 'e2e/lab/photos.html' } } }
    : {},
});
