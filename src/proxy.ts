import { NextResponse, type NextRequest } from 'next/server';

import {
  buildWidgetFrameAncestorsCsp,
  normalizeWidgetOrigin,
  resolveWidgetAllowedOriginsForCsp,
} from '@/lib/widget/widget-origin';

const WIDGET_ROUTE_PATTERN = /^\/([^/]+)\/widget(?:\/|$)/;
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
 * `/<tenantSlug>/widget` and rejects explicit untrusted host origins with `403`.
 */
export function proxy(request: NextRequest): NextResponse {
  const match = WIDGET_ROUTE_PATTERN.exec(request.nextUrl.pathname);
  if (!match?.[1]) {
    return NextResponse.next();
  }

  const tenantSlug = decodeURIComponent(match[1]);
  const allowedOrigins = resolveWidgetAllowedOriginsForCsp(tenantSlug);
  const csp = buildWidgetFrameAncestorsCsp(allowedOrigins);
  const selfOrigin = resolveSelfOrigin(request);

  if (hasUntrustedRequestHeader(request, selfOrigin, allowedOrigins)) {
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
  matcher: ['/:tenantSlug/widget', '/:tenantSlug/widget/:path*'],
};
