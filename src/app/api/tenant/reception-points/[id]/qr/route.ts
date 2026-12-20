import { NextResponse } from 'next/server';

import {
  RECEPTION_POINT_DOMAIN_ERROR_MESSAGES,
  receptionQrResponseSchema,
  rewriteReceptionCheckInUrl,
} from '@/features/tenant-admin/reception-points/reception-points.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import { resolveExpectedOrigin } from '@/lib/bff/expected-origin';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

interface ReceptionPointQrContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: ReceptionPointQrContext) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/check-in/reception-points/${encodeURIComponent(id)}/qr`,
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, RECEPTION_POINT_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = receptionQrResponseSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(502, 'SYS_005', 'Không thể đọc dữ liệu mã QR của điểm tiếp đón.');
  }

  const origin = resolveExpectedOrigin(request);
  const rewrittenUrl = rewriteReceptionCheckInUrl(
    parsed.data.checkInUrl,
    origin,
    auth.tenantCode,
    parsed.data.qrToken
  );

  return NextResponse.json({
    success: true,
    data: {
      ...parsed.data,
      checkInUrl: rewrittenUrl,
    },
  });
}
