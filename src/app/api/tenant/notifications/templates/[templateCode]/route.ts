import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  NOTIFICATION_DOMAIN_ERROR_MESSAGES,
  NOTIFICATION_TEMPLATE_CODES,
  notificationTemplateResponseSchema,
  upsertNotificationTemplateSchema,
  type NotificationTemplateCode,
} from '@/features/tenant-admin/notifications/notifications.schema';
import { supportsSubjectTemplate } from '@/features/tenant-admin/notifications/notifications-model';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  buildZodValidationErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

interface TemplateRouteContext {
  params: Promise<{ templateCode: string }>;
}

function isAllowedTemplateCode(value: string): value is NotificationTemplateCode {
  return (NOTIFICATION_TEMPLATE_CODES as readonly string[]).includes(value);
}

export async function PUT(request: Request, context: TemplateRouteContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { templateCode } = await context.params;
  if (!isAllowedTemplateCode(templateCode)) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã mẫu thông báo không hợp lệ.');
  }

  if (templateCode === 'APT_CONFIRMATION') {
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Mẫu thông báo xác nhận lịch hẹn dùng nội dung cố định và không thể chỉnh sửa.'
    );
  }

  const rawBody = await readJsonBody(request);
  const parsed = upsertNotificationTemplateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildZodValidationErrorResponse(
      parsed.error,
      'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.'
    );
  }

  const templatesResult = await proxyTenantBackend({
    path: '/api/v1/notifications/templates',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!templatesResult.ok) {
    return buildTenantProxyErrorResponse(templatesResult, NOTIFICATION_DOMAIN_ERROR_MESSAGES);
  }

  const templatesEnvelope = parseBackendSuccessEnvelope(templatesResult.payload);
  const templatesParsed = z
    .array(notificationTemplateResponseSchema)
    .safeParse(templatesEnvelope?.data);
  if (!templatesParsed.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu mẫu thông báo trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  const current = templatesParsed.data.find((item) => item.templateCode === templateCode);
  if (!current) {
    return buildBffErrorResponse(404, 'NOTIF_005', 'Không tìm thấy mẫu thông báo cho cơ sở.');
  }

  const normalizedSubject = parsed.data.subjectTemplate ? parsed.data.subjectTemplate : null;
  const body: Record<string, unknown> = {
    templateName: parsed.data.templateName,
    channel: current.channel,
    bodyTemplate: parsed.data.bodyTemplate,
    isActive: true,
    subjectTemplate: supportsSubjectTemplate(templateCode) ? normalizedSubject : null,
  };

  const result = await proxyTenantBackend({
    path: `/api/v1/notifications/templates/${encodeURIComponent(templateCode)}`,
    method: 'PUT',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, NOTIFICATION_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const updated = notificationTemplateResponseSchema.safeParse(envelope?.data);
  if (!updated.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Không thể đọc thông tin mẫu thông báo vừa cập nhật. Vui lòng làm mới danh sách.'
    );
  }

  return NextResponse.json(
    { success: true, data: updated.data },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
