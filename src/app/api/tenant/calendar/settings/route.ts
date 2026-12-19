import { NextResponse } from 'next/server';

import {
  CALENDAR_DOMAIN_ERROR_MESSAGES,
  calendarSettingsResponseSchema,
  updateCalendarSettingsSchema,
} from '@/features/tenant-admin/schedule/schedule.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

export async function GET(request: Request) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/calendar/settings',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, CALENDAR_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const parsed = calendarSettingsResponseSchema.safeParse(envelope?.data);
  if (!parsed.success) {
    return buildBffErrorResponse(502, 'SYS_005', 'Không thể đọc chính sách đặt hẹn của cơ sở.');
  }

  return NextResponse.json({ success: true, data: parsed.data });
}

export async function PUT(request: Request) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = updateCalendarSettingsSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === 'string' && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return buildBffErrorResponse(400, 'SYS_002', 'Thông số chính sách đặt hẹn không hợp lệ.', {
      data: fieldErrors,
    });
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/calendar/settings',
    method: 'PUT',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: parsed.data,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, CALENDAR_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const settings = calendarSettingsResponseSchema.safeParse(envelope?.data);
  if (!settings.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Đã lưu chính sách nhưng không thể đọc lại cấu hình.'
    );
  }

  return NextResponse.json({ success: true, data: settings.data });
}
