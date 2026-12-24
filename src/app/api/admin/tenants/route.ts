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
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { normalizePaginatedResult, resolvePageRequest } from '@/lib/bff/pagination';
import {
  buildPlatformAdminProxyErrorResponse,
  buildPlatformAdminSuccessResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';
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

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'GET',
    path: '/api/v1/central/tenants',
    query: search,
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến hệ thống quản lý cơ sở. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi danh sách cơ sở không hợp lệ. Vui lòng thử lại sau.',
    });
  }

  const normalized = normalizePaginatedResult(proxy.payload, tenantMonitoringRowSchema);
  if (!normalized) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi danh sách cơ sở không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return buildPlatformAdminSuccessResponse(normalized);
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

  const proxy = await proxyPlatformAdminBackend({
    auth,
    method: 'POST',
    path: '/api/v1/central/tenants',
    body: outgoingBody,
  });

  if (!proxy.ok) {
    return buildPlatformAdminProxyErrorResponse(proxy, {
      networkErrorMessage: 'Không thể kết nối đến hệ thống tạo cơ sở. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi tạo cơ sở không hợp lệ. Vui lòng thử lại sau.',
      domainErrorOverrides: {
        TENANT_010: {
          status: 409,
          message: TENANT_DUPLICATE_ERROR_MESSAGE,
        },
      },
    });
  }

  return buildPlatformAdminSuccessResponse(proxy.payload, 201);
}
