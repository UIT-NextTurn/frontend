import { NextResponse } from 'next/server';

import { rotateWidgetSecretResponseSchema } from '@/features/widget/widget-management.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildPlatformAdminProxyErrorResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';
import { invalidateWidgetTenantConfigCache } from '@/lib/widget/widget-config';

const ROTATE_SECRET_INVALID_RESPONSE_MESSAGE =
  'Không thể xoay khóa bí mật Widget lúc này. Vui lòng thử lại sau.';

export interface PlatformTenantWidgetRouteContext {
  params: Promise<{ tenantId: string }>;
}

/**
 * Platform Administrator rotate Widget Secret Key BFF route
 * (`POST /api/admin/tenants/[tenantId]/widget/rotate-secret`) with same-origin CSRF protection.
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

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'POST',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/widget/rotate-secret`,
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến nền tảng quản lý Widget. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi xoay khóa bí mật Widget không hợp lệ.',
    });
  }

  const envelope = parseBackendSuccessEnvelope(proxy.payload);
  const rotated = rotateWidgetSecretResponseSchema.safeParse(envelope?.data);
  if (!rotated.success) {
    return buildBffErrorResponse(502, 'SYS_005', ROTATE_SECRET_INVALID_RESPONSE_MESSAGE);
  }

  invalidateWidgetTenantConfigCache(rotated.data.tenantCode);

  return NextResponse.json(
    { success: true, data: rotated.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
