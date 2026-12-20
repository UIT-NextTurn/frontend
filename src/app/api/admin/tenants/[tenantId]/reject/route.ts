import { NextResponse } from 'next/server';
import { z } from 'zod';

import { TENANT_ALREADY_PROCESSED_MESSAGE } from '@/features/platform/tenant.types';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { requirePlatformAdminBff } from '@/lib/bff/platform-admin-auth';

const rejectBodySchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Vui lòng nhập lý do từ chối hồ sơ.')
    .max(500, 'Lý do từ chối không vượt quá 500 ký tự.'),
});

/**
 * Rejects a `PENDING_APPROVAL` Tenant (`POST /api/admin/tenants/[tenantId]/reject`).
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

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu gửi lên không hợp lệ.');
  }

  const parsed = rejectBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? 'Vui lòng nhập lý do từ chối hồ sơ.';
    return buildBffErrorResponse(400, 'TENANT_020', message, {
      data: { reason: message },
    });
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${auth.backendUrl}/api/v1/central/tenants/${encodeURIComponent(trimmedId)}/reject`,
      {
        method: 'POST',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${auth.accessToken}`,
        },
        body: JSON.stringify({ reason: parsed.data.reason }),
      }
    );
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
      'Phản hồi từ chối hồ sơ không hợp lệ.'
    );
  }

  if (!upstream.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    if (mapped.errorCode === 'TENANT_020') {
      return buildBffErrorResponse(400, 'TENANT_020', 'Vui lòng nhập lý do từ chối hồ sơ.', {
        data: { reason: 'Vui lòng nhập lý do từ chối hồ sơ.' },
      });
    }

    if (mapped.errorCode === 'TENANT_019') {
      return buildBffErrorResponse(409, 'TENANT_019', TENANT_ALREADY_PROCESSED_MESSAGE);
    }

    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  return NextResponse.json(
    { success: true, data: envelope ? envelope.data : payload },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
