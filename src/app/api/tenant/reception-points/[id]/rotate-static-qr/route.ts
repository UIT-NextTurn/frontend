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

interface RotateQrRouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RotateQrRouteContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { id } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/check-in/reception-points/${encodeURIComponent(id)}/rotate-static-qr`,
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, RECEPTION_POINT_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = receptionQrResponseSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(502, 'SYS_005', 'Không thể đọc mã QR mới sau khi làm mới.');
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
