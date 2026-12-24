import 'server-only';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  projectPublicTicketResponse,
  type ProjectedPublicTicket,
} from '@/lib/bff/public-projections';
import { getServerEnv } from '@/lib/env';

export type InitialPublicTicketResult =
  { ok: true; ticket: ProjectedPublicTicket } | { ok: false; status: number; message: string };

/**
 * Fetches and PII-projects a single Public Queue Ticket server-side for
 * `/<tenantSlug>/tickets/[code]`.
 */
export async function fetchInitialPublicTicket(
  tenantSlug: string,
  ticketCode: string
): Promise<InitialPublicTicketResult> {
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  const trimmedCode = ticketCode.trim();
  if (!parsedTenantCode.success || !trimmedCode) {
    return { ok: false, status: 400, message: 'Mã phiếu hoặc mã cơ sở không hợp lệ.' };
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return {
      ok: false,
      status: 503,
      message: 'Nền tảng tra cứu phiếu chưa sẵn sàng. Vui lòng thử lại sau.',
    };
  }

  let upstream: Response;
  try {
    const search = new URLSearchParams({ tenantCode: parsedTenantCode.data });
    upstream = await fetch(
      `${backendUrl}/api/v1/public/tickets/${encodeURIComponent(trimmedCode)}?${search.toString()}`,
      {
        method: 'GET',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          'X-Tenant-Code': parsedTenantCode.data,
        },
      }
    );
  } catch {
    return {
      ok: false,
      status: 503,
      message: 'Không thể kết nối đến nền tảng tra cứu phiếu. Vui lòng thử lại sau.',
    };
  }

  if (upstream.status === 404) {
    return {
      ok: false,
      status: 404,
      message: 'Không tìm thấy phiếu thứ tự này tại cơ sở.',
    };
  }

  if (!upstream.ok) {
    return {
      ok: false,
      status: upstream.status,
      message: 'Không thể tải thông tin phiếu thứ tự lúc này. Vui lòng thử lại sau.',
    };
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return {
      ok: false,
      status: 502,
      message: 'Phản hồi phiếu thứ tự không hợp lệ. Vui lòng thử lại sau.',
    };
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  const projected = projectPublicTicketResponse(envelope ? envelope.data : payload);
  if (!projected) {
    return {
      ok: false,
      status: 502,
      message: 'Phản hồi phiếu thứ tự không hợp lệ. Vui lòng thử lại sau.',
    };
  }

  return { ok: true, ticket: projected };
}
