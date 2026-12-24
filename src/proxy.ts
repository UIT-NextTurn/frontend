import { NextResponse, type NextRequest } from 'next/server';

import {
  buildWidgetFrameAncestorsCsp,
  normalizeWidgetOrigin,
  resolveWidgetAllowedOriginsForCsp,
} from '@/lib/widget/widget-origin';

const WIDGET_ROUTE_PATTERN = /^\/([^/]+)\/widget(?:\/|$)/;
const APPOINTMENT_CONFIRMATION_ROUTE_PATTERN = /^\/([^/]+)\/appointments\/([^/]+)\/?$/;
const UNTRUSTED_ORIGIN_MESSAGE =
  'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.';

function resolveSelfOrigin(request: NextRequest): string | null {
  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  if (forwardedHost) {
    const rawProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
    const protocol =
      rawProto === 'http' || rawProto === 'https'
        ? rawProto
        : request.nextUrl.protocol.replace(/:$/, '');
    return normalizeWidgetOrigin(`${protocol}://${forwardedHost}`, { allowLocalhostHttp: true });
  }

  return normalizeWidgetOrigin(request.nextUrl.origin, { allowLocalhostHttp: true });
}

function isHeaderOriginPermitted(
  candidateOrigin: string | null,
  selfOrigin: string | null,
  allowedOrigins: readonly string[]
): boolean {
  if (!candidateOrigin) {
    return false;
  }
  if (selfOrigin && candidateOrigin === selfOrigin) {
    return true;
  }
  return allowedOrigins.includes(candidateOrigin);
}

function hasUntrustedRequestHeader(
  request: NextRequest,
  selfOrigin: string | null,
  allowedOrigins: readonly string[]
): boolean {
  const rawOrigin = request.headers.get('origin');
  if (rawOrigin !== null) {
    const normalizedOrigin = normalizeWidgetOrigin(rawOrigin);
    if (!isHeaderOriginPermitted(normalizedOrigin, selfOrigin, allowedOrigins)) {
      return true;
    }
  }

  const rawReferer = request.headers.get('referer')?.trim();
  if (rawReferer) {
    let refererOrigin: string | null = null;
    try {
      refererOrigin = normalizeWidgetOrigin(new URL(rawReferer).origin);
    } catch {
      refererOrigin = null;
    }
    if (!isHeaderOriginPermitted(refererOrigin, selfOrigin, allowedOrigins)) {
      return true;
    }
  }

  return false;
}

/**
 * Emits per-Tenant `Content-Security-Policy: frame-ancestors` headers on
 * `/<tenantSlug>/widget` and `/<tenantSlug>/appointments/[appointmentCode]`,
 * and rejects explicit untrusted framing requests with `403`.
 */
export function proxy(request: NextRequest): NextResponse {
  const widgetMatch = WIDGET_ROUTE_PATTERN.exec(request.nextUrl.pathname);
  const appointmentMatch = widgetMatch
    ? null
    : APPOINTMENT_CONFIRMATION_ROUTE_PATTERN.exec(request.nextUrl.pathname);
  const rawTenantSlug = widgetMatch?.[1] ?? appointmentMatch?.[1];

  if (!rawTenantSlug) {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-nt-pathname', `${request.nextUrl.pathname}${request.nextUrl.search}`);
    return NextResponse.next({ request: { headers: requestHeaders } });
  }

  // Keep `/appointments/lookup` unrestricted for web use; match only `[appointmentCode]`.
  if (appointmentMatch && appointmentMatch[2] === 'lookup') {
    return NextResponse.next();
  }

  const tenantSlug = decodeURIComponent(rawTenantSlug);
  const allowedOrigins = resolveWidgetAllowedOriginsForCsp(tenantSlug);
  const csp = buildWidgetFrameAncestorsCsp(allowedOrigins);
  const selfOrigin = resolveSelfOrigin(request);

  const shouldEnforceOriginHeader =
    Boolean(widgetMatch) ||
    request.nextUrl.searchParams.get('presentation') === 'widget' ||
    request.headers.get('sec-fetch-dest') === 'iframe';

  if (shouldEnforceOriginHeader && hasUntrustedRequestHeader(request, selfOrigin, allowedOrigins)) {
    return NextResponse.json(
      {
        success: false,
        errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
        message: UNTRUSTED_ORIGIN_MESSAGE,
      },
      {
        status: 403,
        headers: {
          'Content-Security-Policy': csp,
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const response = NextResponse.next();
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    '/:tenantSlug/widget',
    '/:tenantSlug/widget/:path*',
    '/:tenantSlug/appointments/:appointmentCode',
    '/:tenantSlug/tenant',
    '/:tenantSlug/tenant/:path*',
    '/:tenantSlug/counter',
    '/:tenantSlug/counter/:path*',
    '/admin',
    '/admin/:path*',
  ],
};
