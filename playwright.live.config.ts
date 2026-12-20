import { defineConfig } from '@playwright/test';

/**
 * Opt-in live staging profile for nextturn-dev.li-pomano.ts.net.
 *
 * Default CI uses `playwright.config.ts` (`testDir: './e2e'`), so
 * `pnpm test:e2e` never discovers or touches these specs. Every live spec is
 * additionally gated behind `NEXTTURN_LIVE_E2E=1` and skips with an explicit
 * diagnostic when the flag or a required live fixture is absent.
 */
export default defineConfig({
  testDir: './live-e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  reporter: 'list',
  timeout: 120_000,
  use: {
    baseURL:
      process.env.NEXTTURN_LIVE_BACKEND_ORIGIN ?? 'http://nextturn-dev.li-pomano.ts.net:8080',
    trace: 'off',
  },
  projects: [
    {
      name: 'live-staging',
    },
  ],
});
