import { NextResponse } from 'next/server';

import {
  NOTIFICATION_DOMAIN_ERROR_MESSAGES,
  reminderDispatchSummaryResponseSchema,
} from '@/features/tenant-admin/notifications/notifications.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

export async function POST(request: Request) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/notifications/reminders/run',
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, NOTIFICATION_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = reminderDispatchSummaryResponseSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Không thể đọc kết quả quét nhắc lịch hẹn. Vui lòng thử lại.'
    );
  }

  return NextResponse.json(
    { success: true, data: parsed.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
