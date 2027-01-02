import { NextResponse } from 'next/server';

import { tenantWidgetConfigSchema } from '@/features/widget/widget-management.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildPlatformAdminProxyErrorResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';

const WIDGET_CONFIG_INVALID_MESSAGE =
  'Không thể đọc cấu hình tích hợp Widget của cơ sở. Vui lòng thử lại.';

export interface PlatformTenantWidgetRouteContext {
  params: Promise<{ tenantId: string }>;
}

/**
 * Platform Administrator Widget configuration BFF route
 * (`GET /api/admin/tenants/[tenantId]/widget`). Proxies
 * `GET /api/v1/central/tenants/{tenantId}/widget` without exposing `widgetSecretKey`.
 */
export async function GET(request: Request, context: PlatformTenantWidgetRouteContext) {
  void request;
  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const { tenantId } = await context.params;
  const trimmedId = tenantId.trim();
  if (!trimmedId) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã định danh cơ sở không hợp lệ.');
  }

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'GET',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/widget`,
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến nền tảng quản lý Widget. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi cấu hình Widget không hợp lệ.',
    });
  }

  const envelope = parseBackendSuccessEnvelope(proxy.payload);
  const parsed = tenantWidgetConfigSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(502, 'SYS_005', WIDGET_CONFIG_INVALID_MESSAGE);
  }

  return NextResponse.json(
    { success: true, data: parsed.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
