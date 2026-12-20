import 'server-only';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { isSafeHttpUrl } from '@/lib/bff/safe-url';

export interface RewriteCheckInUrlOptions {
  origin: string;
  tenantSlug: string;
  /** Fallback Reception QR token used when `checkInUrl` omits its `token` parameter. */
  fallbackToken?: string;
}

/**
 * Rewrites a backend-relative `ReceptionQrResponse.checkInUrl`
 * (`/check-in?tenantCode=<code>&token=<token>[&serviceId=...]`) into a safe
 * absolute frontend URL (`https://<host>/<tenantSlug>/check-in?token=...`)
 * preserving optional `serviceId` and omitting `tenantCode` from the query
 * string because the tenant slug lives in the path (ISS-010 §C9).
 */
export function rewriteReceptionCheckInUrl(
  rawCheckInUrl: string,
  options: RewriteCheckInUrlOptions
): string | null {
  const parsedSlug = tenantCodeSchema.safeParse(options.tenantSlug);
  if (!parsedSlug.success) {
    return null;
  }

  const trimmedOrigin = options.origin.trim();
  if (!isSafeHttpUrl(trimmedOrigin)) {
    return null;
  }

  const trimmedCheckInUrl = rawCheckInUrl.trim();
  if (!trimmedCheckInUrl) {
    return null;
  }

  let baseOrigin: string;
  try {
    baseOrigin = new URL(trimmedOrigin).origin;
  } catch {
    return null;
  }

  let parsedUpstream: URL;
  try {
    parsedUpstream = new URL(trimmedCheckInUrl, baseOrigin);
  } catch {
    return null;
  }

  const token =
    parsedUpstream.searchParams.get('token')?.trim() || options.fallbackToken?.trim() || '';
  if (!token) {
    return null;
  }

  const rewritten = new URL(`/${encodeURIComponent(parsedSlug.data)}/check-in`, baseOrigin);
  rewritten.searchParams.set('token', token);

  const serviceId = parsedUpstream.searchParams.get('serviceId')?.trim();
  if (serviceId) {
    rewritten.searchParams.set('serviceId', serviceId);
  }

  const finalUrl = rewritten.toString();
  return isSafeHttpUrl(finalUrl) ? finalUrl : null;
}

export interface ReceptionQrPayloadWithUrl {
  checkInUrl?: string | null;
  qrMode?: string | null;
  [key: string]: unknown;
}

/**
 * Returns a shallow clone of a `ReceptionQrResponse`-like payload with its
 * `checkInUrl` rewritten to an absolute tenant-scoped check-in URL. Works for
 * both `STATIC` and `DYNAMIC` Reception Points.
 */
export function rewriteReceptionQrResponseUrl<T extends ReceptionQrPayloadWithUrl>(
  payload: T,
  options: RewriteCheckInUrlOptions
): T | null {
  if (typeof payload.checkInUrl !== 'string') {
    return null;
  }

  const rewritten = rewriteReceptionCheckInUrl(payload.checkInUrl, options);
  if (!rewritten) {
    return null;
  }

  return {
    ...payload,
    checkInUrl: rewritten,
  };
}
