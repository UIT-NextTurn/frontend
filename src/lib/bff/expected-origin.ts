import 'server-only';

import { resolveOriginFromHeaders, resolveRequestOrigin } from '@/lib/bff/request-origin';

/**
 * Resolves the browser-visible origin from Next.js request headers, honouring
 * `x-forwarded-host` and `x-forwarded-proto` independently before falling back
 * to `host`.
 */
export function resolveExpectedOriginFromHeaders(headerList: Pick<Headers, 'get'>): string | null {
  return resolveOriginFromHeaders(headerList);
}

/**
 * Resolves the browser-visible origin, honouring the reverse proxy's forwarded
 * host and protocol independently so a same-origin check matches the page the
 * browser loaded even when `x-forwarded-host` is omitted.
 */
export function resolveExpectedOrigin(request: Request): string {
  return resolveRequestOrigin(request);
}
