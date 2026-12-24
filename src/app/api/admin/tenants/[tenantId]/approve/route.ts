import { NextResponse } from 'next/server';

import { ENTERPRISE_QUOTA_PRESET, normalizeTenantQuotas } from '@/features/platform/quota-preset';
import {
  QUOTA_ELEVATION_WARNING_MESSAGE,
  TENANT_ALREADY_PROCESSED_MESSAGE,
} from '@/features/platform/tenant.types';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse, parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  buildPlatformAdminProxyErrorResponse,
  buildPlatformAdminSuccessResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from '@/lib/bff/platform-admin-auth';
import { isRecord } from '@/lib/sse/projection';

function buildQuotaElevationWarningResponse(activatedTenant: unknown): NextResponse {
  return NextResponse.json(
    {
      success: true,
      data: activatedTenant,
      warning: {
        code: 'QUOTA_ELEVATION_FAILED',
        message: QUOTA_ELEVATION_WARNING_MESSAGE,
        retryable: true,
      },
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

/**
 * Approval Orchestration BFF route (`POST /api/admin/tenants/[tenantId]/approve`).
 * 1. Calls `POST /api/v1/central/tenants/{tenantId}/approve` using the
 *    `Platform Administrator` Bearer token.
 * 2. Immediately chains `PUT /api/v1/central/tenants/{tenantId}/quotas` with
 *    normalized `ENTERPRISE_QUOTA_PRESET`.
 * 3. On partial failure (`approve` 200, `quotas` failure), logs upstream
 *    diagnostics server-side only and returns HTTP `200` with `activatedTenant`
 *    and `warning.code === "QUOTA_ELEVATION_FAILED"` (never `207` or `502`).
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenantId: string }> }
) {
  const csrfError = enforceCsrfProtection(request);
  if (csrfError) {
    return csrfError;
  }

  const auth = await requirePlatformAdminBff();
  if (!auth.ok) {
    return auth.response;
  }

  const { tenantId } = await params;
  const trimmedId = tenantId.trim();
  if (!trimmedId) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã định danh cơ sở không hợp lệ.');
  }

  // Step 1: Approve tenant
  const approveProxy = await proxyPlatformAdminBackend({
    auth,
    method: 'POST',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/approve`,
  });

  if (!approveProxy.ok) {
    return buildPlatformAdminProxyErrorResponse(approveProxy, {
      networkErrorMessage: 'Không thể kết nối đến hệ thống phê duyệt cơ sở. Vui lòng thử lại sau.',
      invalidJsonMessage: 'Phản hồi phê duyệt cơ sở không hợp lệ.',
      domainErrorOverrides: {
        TENANT_019: {
          status: 409,
          message: TENANT_ALREADY_PROCESSED_MESSAGE,
        },
      },
    });
  }

  const approveEnvelope = parseBackendSuccessEnvelope(approveProxy.payload);
  const activatedTenant = approveEnvelope ? approveEnvelope.data : approveProxy.payload;

  // Step 2: Immediately elevate quotas to Standard Quota (`ENTERPRISE_QUOTA_PRESET`)
  const standardQuotas = normalizeTenantQuotas(ENTERPRISE_QUOTA_PRESET);
  const quotaProxy = await proxyPlatformAdminBackend({
    auth,
    method: 'PUT',
    path: `/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/quotas`,
    body: standardQuotas,
  });

  if (!quotaProxy.ok) {
    if (quotaProxy.networkError) {
      console.error(
        JSON.stringify({
          event: 'quota_elevation_failed',
          tenantId: trimmedId,
          reason: 'network_error',
        })
      );
    } else {
      const upstreamErrorCode =
        isRecord(quotaProxy.payload) && typeof quotaProxy.payload.errorCode === 'string'
          ? quotaProxy.payload.errorCode
          : null;
      console.error(
        JSON.stringify({
          event: 'quota_elevation_failed',
          tenantId: trimmedId,
          upstreamStatus: quotaProxy.status,
          upstreamErrorCode,
        })
      );
    }

    return buildQuotaElevationWarningResponse(activatedTenant);
  }

  const quotaEnvelope = parseBackendSuccessEnvelope(quotaProxy.payload);
  const quotaData = quotaEnvelope ? quotaEnvelope.data : quotaProxy.payload;

  // Return fresh quotas merged onto the activated tenant when quotaData is a quota object,
  // or quotaData directly when it already represents the full tenant.
  const mergedData =
    isRecord(activatedTenant) && isRecord(quotaData) && !('tenantCode' in quotaData)
      ? { ...activatedTenant, quotas: quotaData }
      : quotaData;

  return buildPlatformAdminSuccessResponse(mergedData);
}
