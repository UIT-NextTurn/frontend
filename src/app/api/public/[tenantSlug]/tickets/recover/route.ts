import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { getCustomerTokenCookieNames } from '@/lib/auth/customer-session';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';
import { projectPublicTicketListResponse } from '@/lib/bff/public-projections';
import { CUSTOMER_RATE_LIMIT_POLICIES, enforceCustomerRateLimits } from '@/lib/bff/rate-limit';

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

  const rawVerificationToken =
    request.headers.get('x-phone-verification-token') ??
    requestUrl.searchParams.get('verificationToken');
  const verificationToken =
    rawVerificationToken && rawVerificationToken.trim().length > 0
      ? rawVerificationToken.trim()
      : undefined;
  const customerCookieNames = getCustomerTokenCookieNames(parsedTenantCode.data);
  const customerAccessToken = readCookieFromHeader(
    request.headers.get('cookie'),
    customerCookieNames.accessToken
  );

  const proxied = await proxyPublicBackend({
    path: '/api/v1/public/tickets/recover',
    query: { customerPhone: parsedPhone.data },
    tenantCode: parsedTenantCode.data,
    headers: {
      'X-Phone-Verification-Token': verificationToken,
      Authorization: customerAccessToken ? `Bearer ${customerAccessToken}` : undefined,
    },
    messages: {
      configError: 'Nền tảng tra cứu phiếu chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng tra cứu phiếu. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi tra cứu phiếu không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied, (upstream) => {
      const mapped = mapBackendErrorEnvelope(upstream);
      if (mapped.errorCode === 'TICKET_009') {
        return buildBffErrorResponse(
          404,
          'TICKET_009',
          'Hiện chưa có phiếu thứ tự nào đang hoạt động cho số điện thoại này hôm nay.'
        );
      }

      return buildMappedBackendErrorResponse(upstream);
    });
  }

  const envelope = parseBackendSuccessEnvelope(proxied.payload);
  const rawList = envelope ? envelope.data : proxied.payload;
  const tickets = projectPublicTicketListResponse(rawList);

  return buildPublicJsonResponse(tickets);
}
