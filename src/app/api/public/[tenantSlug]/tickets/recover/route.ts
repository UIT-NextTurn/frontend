import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { projectPublicTicketListResponse } from '@/lib/bff/public-projections';
import { CUSTOMER_RATE_LIMIT_POLICIES, enforceCustomerRateLimits } from '@/lib/bff/rate-limit';
import { getCustomerTokenCookieNames } from '@/lib/auth/customer-session';
import { getServerEnv } from '@/lib/env';

const phoneSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{10}$/, 'Số điện thoại phải gồm đúng 10 chữ số.');

function readCookieFromHeader(cookieHeader: string | null, cookieName: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${cookieName}=`)) {
      continue;
    }
    const rawValue = trimmed.slice(cookieName.length + 1).trim();
    if (rawValue.length === 0) {
      return null;
    }
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

/**
 * Public Queue Ticket phone-lookup recovery BFF route. Derives `X-Tenant-Code`
 * strictly from `[tenantSlug]`, enforces per-IP and per-phone rate limits,
 * strips PII from every returned Queue Ticket, and maps `TICKET_009` to plain
 * Vietnamese empty-state copy without raw error codes.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const { tenantSlug } = await params;
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const requestUrl = new URL(request.url);
  const rawPhone = requestUrl.searchParams.get('customerPhone') ?? '';
  const parsedPhone = phoneSchema.safeParse(rawPhone);
  if (!parsedPhone.success) {
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Số điện thoại không hợp lệ. Vui lòng nhập đúng 10 chữ số.',
      {
        data: { customerPhone: 'Số điện thoại phải gồm đúng 10 chữ số.' },
      }
    );
  }

  const rateLimited = enforceCustomerRateLimits(
    CUSTOMER_RATE_LIMIT_POLICIES.ticketRecover(request, parsedPhone.data)
  );
  if (rateLimited) {
    return rateLimited;
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Nền tảng tra cứu phiếu chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const rawVerificationToken =
    request.headers.get('x-phone-verification-token') ??
    requestUrl.searchParams.get('verificationToken');
  const verificationToken =
    rawVerificationToken && rawVerificationToken.trim().length > 0
      ? rawVerificationToken.trim()
      : null;
  const customerCookieNames = getCustomerTokenCookieNames(parsedTenantCode.data);
  const customerAccessToken = readCookieFromHeader(
    request.headers.get('cookie'),
    customerCookieNames.accessToken
  );

  const upstreamHeaders: Record<string, string> = {
    Accept: 'application/json',
    'X-Tenant-Code': parsedTenantCode.data,
  };
  if (verificationToken) {
    upstreamHeaders['X-Phone-Verification-Token'] = verificationToken;
  }
  if (customerAccessToken) {
    upstreamHeaders.Authorization = `Bearer ${customerAccessToken}`;
  }

  const search = new URLSearchParams({ customerPhone: parsedPhone.data });
  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/tickets/recover?${search.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      headers: upstreamHeaders,
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến nền tảng tra cứu phiếu. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi tra cứu phiếu không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    if (mapped.errorCode === 'TICKET_009') {
      return buildBffErrorResponse(
        404,
        'TICKET_009',
        'Hiện chưa có phiếu thứ tự nào đang hoạt động cho số điện thoại này hôm nay.'
      );
    }

    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  const rawList = envelope ? envelope.data : payload;
  const tickets = projectPublicTicketListResponse(rawList);

  return NextResponse.json(
    {
      success: true,
      data: tickets,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
