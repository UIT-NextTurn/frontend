import type { NextConfig } from 'next';

import { createDevApiRewrites } from './src/lib/dev-api-rewrites';

/**
 * SSE topology (ADR-0002):
 *
 * - `next dev` forwards `/api/v1/*` to NEXTTURN_BACKEND_URL and disables
 *   response compression so the four browser-native EventSource streams keep a
 *   single same-origin, `SameSite=Lax` connection.
 * - `next start` plus this rewrite is NOT a supported SSE topology. A production
 *   standalone server never receives the rewrite; acceptance and Playwright E2E
 *   run the Caddy profile in `caddy/local.Caddyfile` (compression excluded for
 *   SSE, `flush_interval -1`).
 */
const nextConfig: NextConfig = {
  output: 'standalone',
  compress: false,
  transpilePackages: ['nuqs'],
  async rewrites() {
    return createDevApiRewrites(process.env);
  },
};

export default nextConfig;
