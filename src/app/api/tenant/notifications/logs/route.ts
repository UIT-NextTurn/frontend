import { NextResponse } from 'next/server';

import {
  NOTIFICATION_DOMAIN_ERROR_MESSAGES,
  notificationLogResponseSchema,
} from '@/features/tenant-admin/notifications/notifications.schema';
import { parseNotificationLogsFilters } from '@/features/tenant-admin/notifications/notifications-model';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { normalizePaginatedResult, resolvePageRequest } from '@/lib/bff/pagination';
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

  const url = new URL(request.url);
  const filters = parseNotificationLogsFilters(url.searchParams);
  const pageReq = resolvePageRequest({
    page: url.searchParams.get('page'),
    size: url.searchParams.get('size'),
  });

  const result = await proxyTenantBackend({
    path: '/api/v1/notifications/logs',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: {
      page: String(pageReq.backendPage),
      size: String(pageReq.size),
      ...filters,
    },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, NOTIFICATION_DOMAIN_ERROR_MESSAGES);
  }

  const normalized = normalizePaginatedResult(result.payload, notificationLogResponseSchema);
  if (!normalized) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu nhật ký gửi thông báo trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  return NextResponse.json(
    { success: true, data: normalized },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
