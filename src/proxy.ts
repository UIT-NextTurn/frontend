import { NextResponse, type NextRequest } from 'next/server';

import {
  AUTH_COOKIE_NAMES,
  clearSessionCookies,
  isJwtExpired,
  setSessionCookies,
} from '@/lib/auth/session-cookies';
import { refreshServerSession } from '@/lib/bff/auth-token-proxy';
import {
  buildWidgetFrameAncestorsCsp,
  normalizeWidgetOrigin,
  resolveWidgetAllowedOriginsForCsp,
} from '@/lib/widget/widget-origin';

const WIDGET_ROUTE_PATTERN = /^\/([^/]+)\/widget(?:\/|$)/;
const APPOINTMENT_CONFIRMATION_ROUTE_PATTERN = /^\/([^/]+)\/appointments\/([^/]+)\/?$/;
const TENANT_PORTAL_ROUTE_PATTERN = /^\/([^/]+)\/(?:tenant|counter)(?:\/|$)/;
const UNTRUSTED_ORIGIN_MESSAGE =
  'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.';

function isAdminPortalPath(pathname: string): boolean {
  if (pathname === '/admin') {
    return true;
  }
  if (!pathname.startsWith('/admin/')) {
    return false;
  }
  return pathname !== '/admin/login' && !pathname.startsWith('/admin/login/');
}

function buildUpdatedCookieHeader(request: NextRequest, updates: Record<string, string>): string {
  const cookieMap = new Map<string, string>();
  for (const cookie of request.cookies.getAll()) {
    cookieMap.set(cookie.name, cookie.value);
  }

  for (const [name, value] of Object.entries(updates)) {
    cookieMap.set(name, value);
  }

  const encodedKeys = new Set(Object.keys(updates));
  const pairs: string[] = [];
  for (const [name, value] of cookieMap.entries()) {
    const serialized = encodedKeys.has(name) ? encodeURIComponent(value) : value;
    pairs.push(`${name}=${serialized}`);
  }

  return pairs.join('; ');
}

async function refreshPortalRequest(
  request: NextRequest,
  refreshToken: string,
  isAdminPortal: boolean
): Promise<NextResponse> {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nt-pathname', `${request.nextUrl.pathname}${request.nextUrl.search}`);

  const result = await refreshServerSession(refreshToken);

  if (result.ok) {
    requestHeaders.set(
      'cookie',
      buildUpdatedCookieHeader(request, {
        [AUTH_COOKIE_NAMES.accessToken]: result.tokenData.accessToken,
        [AUTH_COOKIE_NAMES.refreshToken]: result.tokenData.refreshToken,
        [AUTH_COOKIE_NAMES.sessionMeta]: JSON.stringify(result.session),
      })
    );

    const response = NextResponse.next({ request: { headers: requestHeaders } });
    setSessionCookies(response, result.tokenData, result.session);
    return response;
  }

  if (result.shouldClearCookies) {
    const loginPath = isAdminPortal ? '/admin/login' : '/login';
    const origin = resolveSelfOrigin(request) ?? request.nextUrl.origin;
    const response = NextResponse.redirect(new URL(loginPath, origin), 307);
    response.headers.set('Cache-Control', 'no-store');
    clearSessionCookies(response);
    return response;
  }

  // Transient 5xx or network errors preserve existing cookies.
  return NextResponse.next({ request: { headers: requestHeaders } });
}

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
 * rejects explicit untrusted framing requests with `403`, and transparently
 * refreshes expired access tokens on protected portal routes before forwarding
 * requests to Server Components.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  const widgetMatch = WIDGET_ROUTE_PATTERN.exec(pathname);
  const appointmentMatch = widgetMatch
    ? null
    : APPOINTMENT_CONFIRMATION_ROUTE_PATTERN.exec(pathname);
  const rawTenantSlug = widgetMatch?.[1] ?? appointmentMatch?.[1];

  if (!rawTenantSlug) {
    const isAdminPortal = isAdminPortalPath(pathname);
    const isTenantPortal = !isAdminPortal && TENANT_PORTAL_ROUTE_PATTERN.test(pathname);

    if (isAdminPortal || isTenantPortal) {
      const accessToken = request.cookies.get(AUTH_COOKIE_NAMES.accessToken)?.value?.trim() || null;
      const refreshToken =
        request.cookies.get(AUTH_COOKIE_NAMES.refreshToken)?.value?.trim() || null;
      const sessionMeta = request.cookies.get(AUTH_COOKIE_NAMES.sessionMeta)?.value?.trim() || null;

      if ((!accessToken || isJwtExpired(accessToken)) && refreshToken && sessionMeta) {
        return refreshPortalRequest(request, refreshToken, isAdminPortal);
      }
    }

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-nt-pathname', `${pathname}${request.nextUrl.search}`);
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
