import { NextResponse } from 'next/server';

import {
  addWidgetAllowedDomainSchema,
  tenantWidgetConfigSchema,
} from '@/features/widget/widget-management.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  buildZodValidationErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';
import { invalidateWidgetTenantConfigCache } from '@/lib/widget/widget-config';

const ADD_DOMAIN_INVALID_RESPONSE_MESSAGE =
  'Đã thêm tên miền nhưng không thể đọc lại cấu hình Widget. Vui lòng làm mới trang.';

/**
 * Adds an Allowed Origin for the authenticated Tenant Administrator
 * (`POST /api/tenant/widget/domains`) with same-origin CSRF protection.
 */
export async function POST(request: Request) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = addWidgetAllowedDomainSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildZodValidationErrorResponse(
      parsed.error,
      'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.'
    );
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/tenant/admin/widget/domains',
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: { domainName: parsed.data.domainName },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const config = tenantWidgetConfigSchema.safeParse(envelope?.data);
  if (!config.success) {
    return buildBffErrorResponse(502, 'SYS_005', ADD_DOMAIN_INVALID_RESPONSE_MESSAGE);
  }

  invalidateWidgetTenantConfigCache(config.data.tenantCode || auth.tenantCode);

  return NextResponse.json(
    { success: true, data: config.data },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}
