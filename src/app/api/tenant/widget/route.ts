import { NextResponse } from 'next/server';

import { tenantWidgetConfigSchema } from '@/features/widget/widget-management.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

const WIDGET_CONFIG_INVALID_MESSAGE = 'Không thể đọc cấu hình tích hợp Widget. Vui lòng thử lại.';

/**
 * Tenant Administrator Widget configuration BFF route (`GET /api/tenant/widget`).
 * Proxies `GET /api/v1/tenant/admin/widget` with server-derived `X-Tenant-Code`
 * and never exposes `widgetSecretKey`.
 */
export async function GET(request: Request) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/tenant/admin/widget',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = tenantWidgetConfigSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(502, 'SYS_005', WIDGET_CONFIG_INVALID_MESSAGE);
  }

  return NextResponse.json(
    { success: true, data: parsed.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
