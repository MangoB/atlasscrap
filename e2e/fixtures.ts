import { test as base, expect } from '@playwright/test';

/**
 * Every test fails on console errors, uncaught exceptions, CSP violations
 * or any request leaving the app's own origin (no third-party calls allowed).
 */
export const test = base.extend<{
  guard: void;
  allowedErrors: RegExp[];
  allowedOrigins: string[];
}>({
  // console errors a test provokes on purpose (e.g. a blocked request); everything else still fails
  allowedErrors: [[], { option: true }],
  // other sites a test expects (Google Drive, answered by the test itself)
  allowedOrigins: [[], { option: true }],
  guard: [
    async ({ page, baseURL, allowedErrors, allowedOrigins }, use) => {
      const problems: string[] = [];
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (e) =>
          console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`),
        );
      });
      page.on('console', (m) => {
        // the browser asks for the tab icon itself, past the service worker: expected when offline
        if (/ERR_INTERNET_DISCONNECTED/.test(m.text()) && /favicon/.test(m.location().url)) return;
        if (m.type() === 'error' && !allowedErrors.some((re) => re.test(m.text())))
          problems.push(`console: ${m.text()}`);
      });
      page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
      page.on('request', (r) => {
        const url = new URL(r.url());
        if (
          !['blob:', 'data:'].includes(url.protocol) &&
          ![new URL(baseURL!).origin, ...allowedOrigins].includes(url.origin)
        ) {
          problems.push(`external request: ${r.url()}`);
        }
      });
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
