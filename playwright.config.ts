import { defineConfig, devices } from '@playwright/test';

// @playwright/test is pinned to the version matching the preinstalled Chromium.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:8787',
    trace: 'off',
    locale: 'th-TH',
    serviceWorkers: 'block', // only pwa.e2e.ts tests with the service worker on
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
  ],
  webServer: {
    // Serves dist/ exactly like production, including public/_headers (CSP).
    command: 'E2E=1 npm run build && npx wrangler dev --ip 127.0.0.1 --port 8787',
    url: 'http://127.0.0.1:8787',
    reuseExistingServer: false, // a stale server on 8787 would test an old dist/
    timeout: 120_000,
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
});
