import { defineConfig } from '@playwright/test';

/**
 * Local Caddy acceptance profile for browser-native SSE (ADR-0002).
 *
 * This config targets the same-origin Caddy listener from
 * `caddy/local.Caddyfile`, not the Next.js dev server. It is intentionally
 * separate from `playwright.config.ts`, so `pnpm test:e2e` keeps exercising the
 * Next.js BFF routes.
 */
export default defineConfig({
  testDir: './acceptance',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 1,
  reporter: 'list',
  timeout: 40_000,
  use: {
    baseURL: process.env.NEXTTURN_LOCAL_ORIGIN ?? 'http://127.0.0.1:8090',
    trace: 'off',
  },
});
