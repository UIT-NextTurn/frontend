import { NextResponse } from 'next/server';

import { tenantWidgetConfigSchema } from '@/features/widget/widget-management.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';
import { invalidateWidgetTenantConfigCache } from '@/lib/widget/widget-config';

const REMOVE_DOMAIN_INVALID_RESPONSE_MESSAGE =
  'Đã gỡ tên miền nhưng không thể đọc lại cấu hình Widget. Vui lòng làm mới trang.';

export interface TenantWidgetDomainRouteContext {
  params: Promise<{ domainId: string }>;
}

/**
 * Removes an Allowed Origin owned by the authenticated Tenant Administrator
 * (`DELETE /api/tenant/widget/domains/[domainId]`) with same-origin CSRF protection.
 */
export async function DELETE(request: Request, context: TenantWidgetDomainRouteContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { domainId } = await context.params;
  const trimmedDomainId = domainId.trim();
  if (!trimmedDomainId) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã định danh tên miền không hợp lệ.');
  }

  const result = await proxyTenantBackend({
    path: `/api/v1/tenant/admin/widget/domains/${encodeURIComponent(trimmedDomainId)}`,
    method: 'DELETE',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const config = tenantWidgetConfigSchema.safeParse(envelope?.data);
  if (!config.success) {
    return buildBffErrorResponse(502, 'SYS_005', REMOVE_DOMAIN_INVALID_RESPONSE_MESSAGE);
  }

  invalidateWidgetTenantConfigCache(config.data.tenantCode || auth.tenantCode);

  return NextResponse.json(
    { success: true, data: config.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
