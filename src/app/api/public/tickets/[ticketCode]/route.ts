import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { projectPublicTicketResponse } from '@/lib/bff/public-projections';
import { getServerEnv } from '@/lib/env';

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
    rawAccessToken && rawAccessToken.trim().length > 0 ? rawAccessToken.trim() : null;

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

  const search = new URLSearchParams({ tenantCode: parsedTenantCode.data });
  const upstreamHeaders: Record<string, string> = {
    Accept: 'application/json',
  };
  if (ticketAccessToken) {
    upstreamHeaders['X-Ticket-Access-Token'] = ticketAccessToken;
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${backendUrl}/api/v1/public/tickets/${encodeURIComponent(parsedTicketCode.data)}?${search.toString()}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: upstreamHeaders,
        credentials: 'omit',
      }
    );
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
    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  const projected = projectPublicTicketResponse(envelope ? envelope.data : payload);
  if (!projected) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi tra cứu phiếu không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: projected,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
