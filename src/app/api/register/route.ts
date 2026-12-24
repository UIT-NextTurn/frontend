import { NextResponse } from 'next/server';

import {
  TENANT_DUPLICATE_ERROR_MESSAGE,
  tenantRegistrationSchema,
} from '@/features/platform/registration.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
} from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';
import { isRecord, readString } from '@/lib/sse/projection';

/**
 * Public Tenant Registration BFF route (`POST /api/register`).
 * Proxies `POST /api/v1/public/tenants/register`, drops the verified upstream
 * JSON body `status: 0` quirk, and returns HTTP `201` `{ success: true, data }`
 * with `data.status === "PENDING_APPROVAL"` and no `quotas` field sent.
 */
export async function POST(request: Request) {
  const csrfError = enforceCsrfProtection(request);
  if (csrfError) {
    return csrfError;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu đăng ký không hợp lệ.');
  }

  const parsed = tenantRegistrationSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? 'tenantCode');
      if (!fieldErrors[field]) {
        fieldErrors[field] = issue.message;
      }
    }
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Vui lòng kiểm tra lại các trường thông tin được đánh dấu.',
      { data: fieldErrors }
    );
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Nền tảng đăng ký cơ sở chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  const outgoingPayload: Record<string, unknown> = {
    tenantName: parsed.data.tenantName,
    tenantCode: parsed.data.tenantCode,
    adminEmail: parsed.data.adminEmail,
    phoneNumber: parsed.data.phoneNumber,
  };
  if (parsed.data.adminFullName) {
    outgoingPayload.adminFullName = parsed.data.adminFullName;
  }
  if (parsed.data.logoUrl) {
    outgoingPayload.logoUrl = parsed.data.logoUrl;
  }
  if (parsed.data.initialPassword) {
    outgoingPayload.initialPassword = parsed.data.initialPassword;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/tenants/register`, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(outgoingPayload),
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến nền tảng đăng ký cơ sở. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi đăng ký cơ sở không hợp lệ. Vui lòng thử lại sau.'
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

  // Strip upstream `status: 0` body quirk and normalize `{ success: true, data }`.
  const rawData = isRecord(payload) && isRecord(payload.data) ? payload.data : payload;
  if (!isRecord(rawData)) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi đăng ký cơ sở không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  const normalizedData = {
    id: readString(rawData, 'id'),
    tenantCode: readString(rawData, 'tenantCode') ?? parsed.data.tenantCode,
    tenantName: readString(rawData, 'tenantName') ?? parsed.data.tenantName,
    adminEmail: readString(rawData, 'adminEmail') ?? parsed.data.adminEmail,
    phoneNumber: readString(rawData, 'phoneNumber') ?? parsed.data.phoneNumber,
    logoUrl: readString(rawData, 'logoUrl'),
    status: readString(rawData, 'status') ?? 'PENDING_APPROVAL',
    createdAt: readString(rawData, 'createdAt'),
  };

  return NextResponse.json(
    {
      success: true,
      data: normalizedData,
    },
    {
      status: 201,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
