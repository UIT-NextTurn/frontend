import { NextResponse } from 'next/server';

import {
  STAFF_DOMAIN_ERROR_MESSAGES,
  staffResponseSchema,
  updateStaffSchema,
} from '@/features/tenant-admin/staff/staff-directory.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildTenantProxyErrorResponse,
  proxyTenantBackend,
  readJsonBody,
  requireTenantAdminSession,
} from '@/lib/bff/tenant-admin-auth';

interface StaffRouteContext {
  params: Promise<{ staffId: string }>;
}

export async function GET(request: Request, context: StaffRouteContext) {
  const auth = await requireTenantAdminSession(request);
  if (!auth.ok) {
    return auth.response;
  }

  const { staffId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/staff/${encodeURIComponent(staffId)}`,
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, STAFF_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const staff = staffResponseSchema.safeParse(envelope?.data);
  if (!staff.success) {
    return buildBffErrorResponse(502, 'SYS_005', 'Không thể đọc thông tin nhân sự.');
  }

  return NextResponse.json({ success: true, data: staff.data });
}

export async function PUT(request: Request, context: StaffRouteContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = updateStaffSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (typeof key === 'string' && !fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.',
      { data: fieldErrors }
    );
  }

  const { staffId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/staff/${encodeURIComponent(staffId)}`,
    method: 'PUT',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body: parsed.data,
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, STAFF_DOMAIN_ERROR_MESSAGES);
  }

  const envelope = parseBackendSuccessEnvelope(result.payload);
  const staff = staffResponseSchema.safeParse(envelope?.data);
  if (!staff.success) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Không thể đọc thông tin nhân sự vừa cập nhật. Vui lòng làm mới danh sách.'
    );
  }

  return NextResponse.json({ success: true, data: staff.data });
}

/**
 * Soft-delete only: always hardcodes `hardDelete=false` upstream per ISS-008.
 */
export async function DELETE(request: Request, context: StaffRouteContext) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const { staffId } = await context.params;
  const result = await proxyTenantBackend({
    path: `/api/v1/staff/${encodeURIComponent(staffId)}`,
    method: 'DELETE',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: { hardDelete: 'false' },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, STAFF_DOMAIN_ERROR_MESSAGES);
  }

  return NextResponse.json({ success: true });
}
