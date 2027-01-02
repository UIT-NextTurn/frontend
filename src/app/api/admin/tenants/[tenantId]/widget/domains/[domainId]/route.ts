import { NextResponse } from 'next/server';

import { tenantWidgetConfigSchema } from '@/features/widget/widget-management.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildPlatformAdminProxyErrorResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';
import { invalidateWidgetTenantConfigCache } from '@/lib/widget/widget-config';

const REMOVE_DOMAIN_INVALID_RESPONSE_MESSAGE =
  'Đã gỡ tên miền nhưng không thể đọc lại cấu hình Widget. Vui lòng làm mới trang.';

export interface PlatformTenantWidgetDomainRouteContext {
  params: Promise<{ tenantId: string; domainId: string }>;
}

/**
 * Platform Administrator remove-Allowed-Origin BFF route
 * (`DELETE /api/admin/tenants/[tenantId]/widget/domains/[domainId]`).
 */
export async function DELETE(request: Request, context: PlatformTenantWidgetDomainRouteContext) {
  const csrfError = enforceCsrfProtection(request);
  if (csrfError) {
    return csrfError;
  }

  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const { tenantId, domainId } = await context.params;
  const trimmedTenantId = tenantId.trim();
  const trimmedDomainId = domainId.trim();
  if (!trimmedTenantId) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã định danh cơ sở không hợp lệ.');
  }
  if (!trimmedDomainId) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã định danh tên miền không hợp lệ.');
  }

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'DELETE',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedTenantId)}/widget/domains/${encodeURIComponent(trimmedDomainId)}`,
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến nền tảng quản lý Widget. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi gỡ tên miền Widget không hợp lệ.',
    });
  }

  const envelope = parseBackendSuccessEnvelope(proxy.payload);
  const config = tenantWidgetConfigSchema.safeParse(envelope?.data);
  if (!config.success) {
    return buildBffErrorResponse(502, 'SYS_005', REMOVE_DOMAIN_INVALID_RESPONSE_MESSAGE);
  }

  invalidateWidgetTenantConfigCache(config.data.tenantCode);

  return NextResponse.json(
    { success: true, data: config.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
