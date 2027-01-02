import { NextResponse } from 'next/server';

import { rotateWidgetSecretResponseSchema } from '@/features/widget/widget-management.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';
import { invalidateWidgetTenantConfigCache } from '@/lib/widget/widget-config';

const ROTATE_SECRET_INVALID_RESPONSE_MESSAGE =
  'Không thể xoay khóa bí mật Widget lúc này. Vui lòng thử lại sau.';

/**
 * Rotates the authenticated Tenant's Widget Secret Key
 * (`POST /api/tenant/widget/rotate-secret`) and returns the new secret exactly once.
 * The response is marked `Cache-Control: no-store` and never persisted by the BFF.
 */
export async function POST(request: Request) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/tenant/admin/widget/rotate-secret',
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const rotated = rotateWidgetSecretResponseSchema.safeParse(envelope?.data);
  if (!rotated.success) {
    return buildBffErrorResponse(502, 'SYS_005', ROTATE_SECRET_INVALID_RESPONSE_MESSAGE);
  }

  invalidateWidgetTenantConfigCache(rotated.data.tenantCode || auth.tenantCode);

  return NextResponse.json(
    { success: true, data: rotated.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
