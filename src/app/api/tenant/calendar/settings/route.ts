import { NextResponse } from 'next/server';

import {
  backendCalendarSettingsResponseSchema,
  CALENDAR_DOMAIN_ERROR_MESSAGES,
  toBackendCalendarSettingsPayload,
  updateCalendarSettingsSchema,
} from '@/features/tenant-admin/schedule/schedule.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  buildZodValidationErrorResponse,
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
  const parsed = backendCalendarSettingsResponseSchema.safeParse(envelope?.data);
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
    return buildZodValidationErrorResponse(
      parsed.error,
      'Thông số chính sách đặt hẹn không hợp lệ.'
    );
  }

  const result = await proxyTenantBackend({
    path: '/api/v1/calendar/settings',
    method: 'PUT',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: toBackendCalendarSettingsPayload(parsed.data),
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, CALENDAR_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const settings = backendCalendarSettingsResponseSchema.safeParse(envelope?.data);
  if (!settings.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Đã lưu chính sách nhưng không thể đọc lại cấu hình.'
    );
  }

  return NextResponse.json({ success: true, data: settings.data });
}
