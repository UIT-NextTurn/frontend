import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  tenantVerifyResponseDataSchema,
  tenantVerifySchema,
} from '@/features/auth/tenant-verify.schema';
import { sanitizeNextPath } from '@/lib/auth/login-redirect';
import { clearPostLoginNextCookie, setPostLoginNextCookie } from '@/lib/auth/session-cookies';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
} from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

const backendVerifySuccessSchema = z.object({
  success: z.literal(true),
  data: tenantVerifyResponseDataSchema,
});

export async function POST(request: Request) {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.', {
      data: { tenantCode: 'Vui lòng nhập mã cơ sở.' },
    });
  }

  const parsedInput = tenantVerifySchema.safeParse(rawBody);
  if (!parsedInput.success) {
    const fieldError = parsedInput.error.issues[0]?.message ?? 'Mã cơ sở không đúng định dạng.';
    return buildBffErrorResponse(400, 'SYS_002', fieldError, {
      data: { tenantCode: fieldError },
    });
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Nền tảng xác thực chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/auth/tenant/verify`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ tenantCode: parsedInput.data.tenantCode }),
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến nền tảng xác thực. Vui lòng thử lại.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      upstream.status === 503 ? 'AUTH_011' : 'SYS_001',
      'Nền tảng xác thực hiện tạm thời gián đoạn. Vui lòng thử lại.'
    );
  }

  const upstreamError = {
    upstreamStatus: upstream.status,
    payload,
    retryAfterHeader: upstream.headers.get('retry-after'),
  };
  const mappedError = mapBackendErrorEnvelope(upstreamError);

  if (upstream.status === 403 && mappedError.errorCode === 'AUTH_004') {
    return buildMappedBackendErrorResponse(upstreamError, {
      message: 'Cơ sở hiện chưa sẵn sàng hoạt động.',
    });
  }

  if (upstream.status === 404 || mappedError.errorCode === 'AUTH_003') {
    return buildMappedBackendErrorResponse(upstreamError, {
      status: 404,
      errorCode: 'AUTH_003',
      message: 'Không tìm thấy cơ sở với mã đã nhập.',
    });
  }

  if (upstream.status === 400 && mappedError.errorCode === 'SYS_002') {
    return buildMappedBackendErrorResponse(upstreamError, {
      message: 'Mã cơ sở không hợp lệ.',
      data: {
        tenantCode: mappedError.data?.tenantCode ?? 'Mã cơ sở không đúng định dạng.',
      },
    });
  }

  if (upstream.status === 400 && mappedError.errorCode === 'AUTH_009') {
    return buildMappedBackendErrorResponse(upstreamError);
  }

  if (upstream.status === 503 || mappedError.errorCode === 'AUTH_011') {
    return buildMappedBackendErrorResponse(upstreamError);
  }

  if (!upstream.ok) {
    return buildMappedBackendErrorResponse(upstreamError, {
      message: 'Không thể khởi tạo phiên đăng nhập. Vui lòng thử lại.',
    });
  }

  const verified = backendVerifySuccessSchema.safeParse(payload);
  if (!verified.success) {
    return buildBffErrorResponse(
      502,
      'AUTH_012',
      'Không thể khởi tạo đường dẫn đăng nhập hợp lệ cho cơ sở.'
    );
  }

  const rawNext =
    typeof rawBody === 'object' &&
    rawBody !== null &&
    'next' in rawBody &&
    typeof (rawBody as { next?: unknown }).next === 'string'
      ? (rawBody as { next: string }).next
      : null;
  const safeNext = sanitizeNextPath(rawNext);

  const response = NextResponse.json(
    {
      success: true,
      data: verified.data.data,
    },
    { status: 200 }
  );

  if (safeNext) {
    setPostLoginNextCookie(response, safeNext);
  } else {
    clearPostLoginNextCookie(response);
  }

  return response;
}
