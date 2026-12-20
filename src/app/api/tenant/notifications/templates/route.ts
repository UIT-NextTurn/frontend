import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  NOTIFICATION_DOMAIN_ERROR_MESSAGES,
  notificationTemplateResponseSchema,
} from '@/features/tenant-admin/notifications/notifications.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

export async function GET(request: Request) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/notifications/templates',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, NOTIFICATION_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = z.array(notificationTemplateResponseSchema).safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu mẫu thông báo trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  return NextResponse.json(
    { success: true, data: parsed.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
