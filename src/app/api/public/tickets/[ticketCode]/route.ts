import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildPublicJsonResponse,
  buildPublicProxyErrorResponse,
  proxyPublicBackend,
} from '@/lib/bff/public-backend-proxy';
import { projectPublicTicketResponse } from '@/lib/bff/public-projections';

const ticketCodeSchema = z.string().trim().min(1);

/**
 * Public Queue Ticket snapshot BFF route. The unauthenticated browser snapshot
 * recovery calls this same-origin handler instead of the backend origin; the
 * handler validates the Tenant code and forwards the request without any
 * browser or staff credentials.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ ticketCode: string }> }
) {
  const { ticketCode: rawTicketCode } = await params;
  const parsedTicketCode = ticketCodeSchema.safeParse(rawTicketCode);
  if (!parsedTicketCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã phiếu không hợp lệ.');
  }

  const requestUrl = new URL(request.url);
  const rawTenantCode = requestUrl.searchParams.get('tenantCode');
  const parsedTenantCode = tenantCodeSchema.safeParse(rawTenantCode);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  const rawAccessToken =
    request.headers.get('x-ticket-access-token') ??
    requestUrl.searchParams.get('ticketAccessToken');
  const ticketAccessToken =
    rawAccessToken && rawAccessToken.trim().length > 0 ? rawAccessToken.trim() : undefined;

  const proxied = await proxyPublicBackend({
    path: `/api/v1/public/tickets/${encodeURIComponent(parsedTicketCode.data)}`,
    query: { tenantCode: parsedTenantCode.data },
    headers: {
      'X-Ticket-Access-Token': ticketAccessToken,
    },
    messages: {
      configError: 'Nền tảng tra cứu phiếu chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng tra cứu phiếu. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi tra cứu phiếu không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied);
  }

  const envelope = parseBackendSuccessEnvelope(proxied.payload);
  const projected = projectPublicTicketResponse(envelope ? envelope.data : proxied.payload);
  if (!projected) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi tra cứu phiếu không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return buildPublicJsonResponse(projected);
}
