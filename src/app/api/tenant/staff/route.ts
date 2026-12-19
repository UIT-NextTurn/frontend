import { NextResponse } from 'next/server';

import {
  createStaffSchema,
  STAFF_DOMAIN_ERROR_MESSAGES,
  STAFF_ROLES,
  STAFF_STATUSES,
  staffResponseSchema,
} from '@/features/tenant-admin/staff/staff-directory.schema';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import { normalizePaginatedResult, resolvePageRequest } from '@/lib/bff/pagination';
import { buildSortQuery } from '@/lib/bff/sort';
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

  const url = new URL(request.url);
  const pageReq = resolvePageRequest({
    page: url.searchParams.get('page'),
    size: url.searchParams.get('size'),
  });
  const sortQuery = buildSortQuery('staff', {
    sort: url.searchParams.get('sort'),
    dir: url.searchParams.get('dir'),
  });

  const keyword = url.searchParams.get('keyword')?.trim() || undefined;
  const rawRole = url.searchParams.get('role')?.trim();
  const role =
    rawRole && (STAFF_ROLES as readonly string[]).includes(rawRole) ? rawRole : undefined;
  const rawStatus = url.searchParams.get('status')?.trim();
  const status =
    rawStatus && (STAFF_STATUSES as readonly string[]).includes(rawStatus) ? rawStatus : undefined;

  const result = await proxyTenantBackend({
    path: '/api/v1/staff',
    method: 'GET',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    query: {
      page: String(pageReq.backendPage),
      size: String(pageReq.size),
      ...sortQuery,
      keyword,
      role,
      status,
    },
  });

  if (!result.ok) {
    return buildTenantProxyErrorResponse(result, STAFF_DOMAIN_ERROR_MESSAGES);
  }

  const normalized = normalizePaginatedResult(result.payload, staffResponseSchema);
  if (!normalized) {
    return buildBffErrorResponse(
      502,
      'SYS_005',
      'Dữ liệu danh sách nhân sự trả về không hợp lệ. Vui lòng thử lại.'
    );
  }

  return NextResponse.json({ success: true, data: normalized });
}

export async function POST(request: Request) {
  const auth = await requireTenantAdminSession(request, { requireCsrf: true });
  if (!auth.ok) {
    return auth.response;
  }

  const rawBody = await readJsonBody(request);
  const parsed = createStaffSchema.safeParse(rawBody);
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

  const body = {
    fullName: parsed.data.fullName,
    email: parsed.data.email,
    phoneNumber: parsed.data.phoneNumber,
    role: parsed.data.role,
    ...(parsed.data.initialPassword ? { initialPassword: parsed.data.initialPassword } : {}),
  };

  const result = await proxyTenantBackend({
    path: '/api/v1/staff',
    method: 'POST',
    accessToken: auth.accessToken,
    tenantCode: auth.tenantCode,
    body,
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
      'Không thể đọc thông tin nhân sự vừa tạo. Vui lòng làm mới danh sách.'
    );
  }

  return NextResponse.json({ success: true, data: staff.data }, { status: 201 });
}
