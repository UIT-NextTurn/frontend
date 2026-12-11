import 'server-only';

import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { mapBackendErrorEnvelope } from '@/lib/bff/envelope';
import { getServerEnv } from '@/lib/env';

const INVALID_PROFILE_MESSAGE = 'Phản hồi thông tin cơ sở không hợp lệ. Vui lòng thử lại sau.';

const tenantProfileEnvelopeSchema = z.object({
  success: z.literal(true),
  data: z.object({
    tenantCode: z.string().min(1),
    tenantName: z.string().trim().min(1),
  }),
});

export interface TenantProfile {
  tenantCode: string;
  tenantName: string;
}

export type TenantProfileResult =
  { ok: true; profile: TenantProfile } | { ok: false; status: number; message: string };

/**
 * Resolves the verified Tenant display name for a Customer-facing route. The
 * Tenant code is validated and sent as `X-Tenant-Code` server-side; the
 * upstream login URL and role list never leave this module.
 */
export async function fetchTenantProfile(tenantSlug: string): Promise<TenantProfileResult> {
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return { ok: false, status: 400, message: 'Mã cơ sở không hợp lệ.' };
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return {
      ok: false,
      status: 503,
      message: 'Hệ thống đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.',
    };
  }

  let upstream: Response;
  try {
    upstream = await fetch(
      `${backendUrl}/api/v1/auth/tenant/${encodeURIComponent(parsedTenantCode.data)}`,
      {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          'X-Tenant-Code': parsedTenantCode.data,
        },
        credentials: 'omit',
      }
    );
  } catch {
    return {
      ok: false,
      status: 503,
      message: 'Không thể kết nối đến hệ thống đặt lịch. Vui lòng thử lại sau.',
    };
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return {
      ok: false,
      status: upstream.status === 503 ? 503 : 502,
      message: INVALID_PROFILE_MESSAGE,
    };
  }

  if (upstream.status === 404) {
    return {
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập. Vui lòng kiểm tra lại đường dẫn.',
    };
  }

  if (!upstream.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
    return { ok: false, status: mapped.status, message: mapped.message };
  }

  const parsedProfile = tenantProfileEnvelopeSchema.safeParse(payload);
  if (!parsedProfile.success) {
    return { ok: false, status: 502, message: INVALID_PROFILE_MESSAGE };
  }

  return {
    ok: true,
    profile: {
      tenantCode: parsedProfile.data.data.tenantCode,
      tenantName: parsedProfile.data.data.tenantName,
    },
  };
}
