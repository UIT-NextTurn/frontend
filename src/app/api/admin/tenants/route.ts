import { NextResponse } from 'next/server';

import {
  normalizeTenantQuotas,
  validateQuotaInputs,
  type PartialTenantQuotaInput,
} from '@/features/platform/quota-preset';
import {
  TENANT_DUPLICATE_ERROR_MESSAGE,
  tenantIdentityFieldsSchema,
} from '@/features/platform/registration.schema';
import { tenantMonitoringRowSchema, tenantStatusSchema } from '@/features/platform/tenant.types';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { normalizePaginatedResult, resolvePageRequest } from '@/lib/bff/pagination';
import { requirePlatformAdminBff } from '@/lib/bff/platform-admin-auth';
import { buildSortQuery } from '@/lib/bff/sort';

/**
 * Platform Tenants list BFF route (`GET /api/admin/tenants`).
 * Translates 1-based `page` to 0-based `page - 1`, restricts `size` to
 * `{20, 50, 100}` (allowing `limit=1` for the pending badge count probe),
 * enforces the `createdAt|tenantName|tenantCode|status` sort whitelist, and
 * normalizes the response into `PaginatedResult<TenantMonitoringRow>`.
 */
export async function GET(request: Request) {
  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const url = new URL(request.url);
  const keyword = url.searchParams.get('keyword')?.trim() ?? '';
  const rawStatus = url.searchParams.get('status')?.trim() ?? '';
  const rawLimit = url.searchParams.get('limit')?.trim();

  const pageRequest = resolvePageRequest({
    page: url.searchParams.get('page'),
    size: url.searchParams.get('size'),
  });
  const sortParams = buildSortQuery('tenants', {
    sort: url.searchParams.get('sort'),
    dir: url.searchParams.get('dir'),
  });

  const search = new URLSearchParams({
    page: String(pageRequest.backendPage),
    limit: rawLimit === '1' ? '1' : String(pageRequest.size),
    ...sortParams,
  });

  if (keyword) {
    search.set('keyword', keyword);
  }
  const parsedStatus = tenantStatusSchema.safeParse(rawStatus);
  if (parsedStatus.success) {
    search.set('status', parsedStatus.data);
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${auth.backendUrl}/api/v1/central/tenants?${search.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${auth.accessToken}`,
      },
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống quản lý cơ sở. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi danh sách cơ sở không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const normalized = normalizePaginatedResult(payload, tenantMonitoringRowSchema);
  if (!normalized) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi danh sách cơ sở không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: normalized,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}

/**
 * Direct Tenant Provisioning BFF route (`POST /api/admin/tenants`).
 * Normalizes `quotas` with `ENTERPRISE_QUOTA_PRESET` so partial quota objects
 * never reach the backend, strictly omits `initialPassword`, and maps
 * `409 TENANT_010` and `400 SYS_002`.
 */
export async function POST(request: Request) {
  const csrfError = enforceCsrfProtection(request);
  if (csrfError) {
    return csrfError;
  }

  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu tạo cơ sở không hợp lệ.');
  }

  const parsedIdentity = tenantIdentityFieldsSchema.safeParse(rawBody);
  const rawQuotas =
    typeof rawBody === 'object' && rawBody !== null
      ? ((rawBody as Record<string, unknown>).quotas as PartialTenantQuotaInput | undefined)
      : undefined;

  const normalizedQuotas = normalizeTenantQuotas(rawQuotas);
  const quotaValidation = validateQuotaInputs(normalizedQuotas);

  const fieldErrors: Record<string, string> = {};
  if (!parsedIdentity.success) {
    for (const issue of parsedIdentity.error.issues) {
      const key = String(issue.path[0] ?? 'tenantCode');
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
  }
  if (!quotaValidation.ok) {
    Object.assign(fieldErrors, quotaValidation.fieldErrors);
  }

  if (Object.keys(fieldErrors).length > 0 || !parsedIdentity.success || !quotaValidation.ok) {
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Vui lòng kiểm tra lại các trường thông tin được đánh dấu.',
      { data: fieldErrors }
    );
  }

  const outgoingBody: Record<string, unknown> = {
    tenantName: parsedIdentity.data.tenantName,
    tenantCode: parsedIdentity.data.tenantCode,
    adminEmail: parsedIdentity.data.adminEmail,
    phoneNumber: parsedIdentity.data.phoneNumber,
    quotas: quotaValidation.data,
  };
  if (parsedIdentity.data.adminFullName) {
    outgoingBody.adminFullName = parsedIdentity.data.adminFullName;
  }
  if (parsedIdentity.data.logoUrl) {
    outgoingBody.logoUrl = parsedIdentity.data.logoUrl;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${auth.backendUrl}/api/v1/central/tenants`, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.accessToken}`,
      },
      body: JSON.stringify(outgoingBody),
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống tạo cơ sở. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi tạo cơ sở không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    if (mapped.errorCode === 'TENANT_010') {
      return buildBffErrorResponse(409, 'TENANT_010', TENANT_DUPLICATE_ERROR_MESSAGE);
    }

    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  return NextResponse.json(
    {
      success: true,
      data: envelope ? envelope.data : payload,
    },
    {
      status: 201,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
