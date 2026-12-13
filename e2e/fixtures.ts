import { test as base, expect } from '@playwright/test';

/**
 * Every test fails on console errors, uncaught exceptions, CSP violations
 * or any request leaving the app's own origin (no third-party calls allowed).
 */
export const test = base.extend<{ guard: void; allowedErrors: RegExp[] }>({
  // console errors a test provokes on purpose (e.g. a blocked request); everything else still fails
  allowedErrors: [[], { option: true }],
  guard: [
    async ({ page, baseURL, allowedErrors }, use) => {
      const problems: string[] = [];
      await page.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (e) =>
          console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`),
        );
      });
      page.on('console', (m) => {
        if (m.type() === 'error' && !allowedErrors.some((re) => re.test(m.text())))
          problems.push(`console: ${m.text()}`);
      });
      page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
      page.on('request', (r) => {
        const url = new URL(r.url());
        if (!['blob:', 'data:'].includes(url.protocol) && url.origin !== new URL(baseURL!).origin) {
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
