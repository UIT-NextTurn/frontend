import 'server-only';

import type { NextResponse } from 'next/server';

import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { resolveRequestOrigin } from '@/lib/bff/request-origin';

export type CsrfFailureReason =
  'missing_origin' | 'invalid_origin' | 'origin_mismatch' | 'invalid_sec_fetch_site';

export type CsrfValidationResult =
  { ok: true; origin: string } | { ok: false; reason: CsrfFailureReason };

export interface CsrfValidationOptions {
  /**
   * Permits `Sec-Fetch-Site: same-site` or `cross-site` when `Origin` still
   * strictly matches `resolveRequestOrigin(request)`. Use strictly on Customer
   * and Widget BFF routes reachable from third-party Business `<iframe>` embeds.
   */
  allowEmbeddedCrossSiteIframe?: boolean;
}

const EMBEDDED_IFRAME_SEC_FETCH_SITES = new Set(['same-origin', 'same-site', 'cross-site']);

/**
 * Validates Origin and Sec-Fetch-Site headers against the browser-visible
 * origin resolved for the request. Sec-Fetch-Site is permitted when absent
 * (non-localhost plain HTTP environments omit Fetch Metadata headers) and
 * rejected when present with any value other than `same-origin` unless
 * `allowEmbeddedCrossSiteIframe` is explicitly enabled.
 */
export function validateCsrfHeaders(
  request: Request,
  options: CsrfValidationOptions = {}
): CsrfValidationResult {
  const rawOrigin = request.headers.get('origin');
  if (!rawOrigin || !rawOrigin.trim()) {
    return { ok: false, reason: 'missing_origin' };
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(rawOrigin.trim());
  } catch {
    return { ok: false, reason: 'invalid_origin' };
  }

  if (parsedOrigin.origin === 'null') {
    return { ok: false, reason: 'invalid_origin' };
  }

  const expectedOrigin = resolveRequestOrigin(request);
  if (parsedOrigin.origin !== expectedOrigin) {
    return { ok: false, reason: 'origin_mismatch' };
  }

  if (request.headers.has('sec-fetch-site')) {
    const rawSecFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase() ?? '';
    const isAllowed = options.allowEmbeddedCrossSiteIframe
      ? EMBEDDED_IFRAME_SEC_FETCH_SITES.has(rawSecFetchSite)
      : rawSecFetchSite === 'same-origin';
    if (!isAllowed) {
      return { ok: false, reason: 'invalid_sec_fetch_site' };
    }
  }

  return { ok: true, origin: parsedOrigin.origin };
}

/**
 * Enforces CSRF protection on state-changing BFF Route Handlers, returning a
 * 403 SYS_009 JSON response on mismatch or null when the request passes.
 */
export function enforceCsrfProtection(
  request: Request,
  options: CsrfValidationOptions = {}
): NextResponse | null {
  const validation = validateCsrfHeaders(request, options);
  if (validation.ok) {
    return null;
  }

  return buildBffErrorResponse(403, 'SYS_009', 'Bạn không có quyền thực hiện thao tác này.');
}
