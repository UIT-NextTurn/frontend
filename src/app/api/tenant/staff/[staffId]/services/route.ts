import { NextResponse } from 'next/server';

import {
  assignStaffServicesSchema,
  backendStaffResponseSchema,
  STAFF_DOMAIN_ERROR_MESSAGES,
} from '@/features/tenant-admin/staff/staff-directory.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

interface StaffServicesRouteContext {
  params: Promise<{ staffId: string }>;
}

export async function PUT(request: Request, context: StaffServicesRouteContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = assignStaffServicesSchema.safeParse(rawBody);
  if (!parsed.success) {
    return buildBffErrorResponse(
      400,
      'STF_004',
      parsed.error.issues[0]?.message ??
        'Vui lòng chọn ít nhất một dịch vụ đang hoạt động để phân công.'
    );
  }

  const { staffId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/staff/${encodeURIComponent(staffId)}/services`,
    method: 'PUT',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: { serviceIds: parsed.data.serviceIds },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, STAFF_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const staff = backendStaffResponseSchema.safeParse(envelope?.data);
  if (!staff.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Đã phân công dịch vụ nhưng không thể đọc lại thông tin nhân sự.'
    );
  }

  return NextResponse.json({ success: true, data: staff.data });
}
