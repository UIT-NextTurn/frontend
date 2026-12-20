import { NextResponse } from 'next/server';

import { ENTERPRISE_QUOTA_PRESET, normalizeTenantQuotas } from '@/features/platform/quota-preset';
import {
  QUOTA_ELEVATION_WARNING_MESSAGE,
  TENANT_ALREADY_PROCESSED_MESSAGE,
} from '@/features/platform/tenant.types';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { requirePlatformAdminBff } from '@/lib/bff/platform-admin-auth';
import { isRecord } from '@/lib/sse/projection';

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
  let approveRes: Response;
  try {
    approveRes = await fetch(
      `${auth.backendUrl}/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/approve`,
      {
        method: 'POST',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${auth.accessToken}`,
        },
      }
    );
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến hệ thống phê duyệt cơ sở. Vui lòng thử lại sau.'
    );
  }

  let approvePayload: unknown;
  try {
    approvePayload = await approveRes.json();
  } catch {
    return buildBffErrorResponse(
      approveRes.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi phê duyệt cơ sở không hợp lệ.'
    );
  }

  if (!approveRes.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: approveRes.status,
      payload: approvePayload,
      retryAfterHeader: approveRes.headers.get('retry-after'),
    });

    if (mapped.errorCode === 'TENANT_019') {
      return buildBffErrorResponse(409, 'TENANT_019', TENANT_ALREADY_PROCESSED_MESSAGE);
    }

    return buildMappedBackendErrorResponse({
      upstreamStatus: approveRes.status,
      payload: approvePayload,
      retryAfterHeader: approveRes.headers.get('retry-after'),
    });
  }

  const approveEnvelope = parseBackendSuccessEnvelope(approvePayload);
  const activatedTenant = approveEnvelope ? approveEnvelope.data : approvePayload;

  // Step 2: Immediately elevate quotas to Standard Quota (`ENTERPRISE_QUOTA_PRESET`)
  const standardQuotas = normalizeTenantQuotas(ENTERPRISE_QUOTA_PRESET);
  let quotaRes: Response;
  try {
    quotaRes = await fetch(
      `${auth.backendUrl}/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/quotas`,
      {
        method: 'PUT',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.accessToken}`,
        },
        body: JSON.stringify(standardQuotas),
      }
    );
  } catch {
    console.error(
      JSON.stringify({
        event: 'quota_elevation_failed',
        tenantId: trimmedId,
        reason: 'network_error',
      })
    );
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

  let quotaPayload: unknown = null;
  try {
    quotaPayload = await quotaRes.json();
  } catch {
    quotaPayload = null;
  }

  if (!quotaRes.ok) {
    const upstreamErrorCode =
      isRecord(quotaPayload) && typeof quotaPayload.errorCode === 'string'
        ? quotaPayload.errorCode
        : null;
    console.error(
      JSON.stringify({
        event: 'quota_elevation_failed',
        tenantId: trimmedId,
        upstreamStatus: quotaRes.status,
        upstreamErrorCode,
      })
    );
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

  const quotaEnvelope = parseBackendSuccessEnvelope(quotaPayload);
  const quotaData = quotaEnvelope ? quotaEnvelope.data : quotaPayload;

  // Return fresh quotas merged onto the activated tenant when quotaData is a quota object,
  // or quotaData directly when it already represents the full tenant.
  const mergedData =
    isRecord(activatedTenant) && isRecord(quotaData) && !('tenantCode' in quotaData)
      ? { ...activatedTenant, quotas: quotaData }
      : quotaData;

  return NextResponse.json(
    {
      success: true,
      data: mergedData,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
