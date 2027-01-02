import { NextResponse } from 'next/server';

import {
  addWidgetAllowedDomainSchema,
  tenantWidgetConfigSchema,
} from '@/features/widget/widget-management.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildPlatformAdminProxyErrorResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';
import { buildZodValidationErrorResponse } from '@/lib/bff/portal-auth-proxy';
import { invalidateWidgetTenantConfigCache } from '@/lib/widget/widget-config';

const ADD_DOMAIN_INVALID_RESPONSE_MESSAGE =
  'Đã thêm tên miền nhưng không thể đọc lại cấu hình Widget. Vui lòng làm mới trang.';

export interface PlatformTenantWidgetRouteContext {
  params: Promise<{ tenantId: string }>;
}

/**
 * Platform Administrator add-Allowed-Origin BFF route
 * (`POST /api/admin/tenants/[tenantId]/widget/domains`) with same-origin CSRF protection.
 */
export async function POST(request: Request, context: PlatformTenantWidgetRouteContext) {
  const csrfError = enforceCsrfProtection(request);
  if (csrfError) {
    return csrfError;
  }

  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const { tenantId } = await context.params;
  const trimmedId = tenantId.trim();
  if (!trimmedId) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã định danh cơ sở không hợp lệ.');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    rawBody = null;
  }

  const parsed = addWidgetAllowedDomainSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildZodValidationErrorResponse(
      parsed.error,
      'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.'
    );
  }

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'POST',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/widget/domains`,
    body: { domainName: parsed.data.domainName },
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến nền tảng quản lý Widget. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi thêm tên miền Widget không hợp lệ.',
    });
  }

  const envelope = parseBackendSuccessEnvelope(proxy.payload);
  const config = tenantWidgetConfigSchema.safeParse(envelope?.data);
  if (!config.success) {
    return buildBffErrorResponse(502, 'SYS_005', ADD_DOMAIN_INVALID_RESPONSE_MESSAGE);
  }

  invalidateWidgetTenantConfigCache(config.data.tenantCode);

  return NextResponse.json(
    { success: true, data: config.data },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}
