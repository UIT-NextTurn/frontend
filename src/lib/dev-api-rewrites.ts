import { isSafeHttpUrl } from './bff/safe-url';

/** A single Next.js rewrite forwarded to the development backend origin. */
export interface ApiRewrite {
  source: string;
  destination: string;
}

/** The only backend prefix proxied by `next dev`; browser-native SSE depends on it. */
export const DEV_API_REWRITE_SOURCE = '/api/v1/:path*';

/**
 * Builds the development-only same-origin API rewrite from `/api/v1/*` to the
 * configured backend. Returns no rewrites outside `next dev`: `next start` with
 * this rewrite is not a supported SSE topology, so acceptance runs through Caddy.
 */
export function createDevApiRewrites(
  env: Readonly<Record<string, string | undefined>>
): ApiRewrite[] {
  if (env.NODE_ENV !== 'development') {
    return [];
  }

  const backendUrl = env.NEXTTURN_BACKEND_URL?.trim();
  if (!backendUrl || !isSafeHttpUrl(backendUrl)) {
    return [];
  }

  return [
    {
      source: DEV_API_REWRITE_SOURCE,
      destination: `${backendUrl.replace(/\/+$/, '')}/api/v1/:path*`,
    },
  ];
}
