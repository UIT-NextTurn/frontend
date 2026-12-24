import { NextResponse } from 'next/server';
import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import {
  buildBffErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
} from '@/lib/bff/envelope';
import { projectPublicTicketResponse } from '@/lib/bff/public-projections';
import {
  assertIssuedTicketReceptionPoint,
  enforceReceptionPointToken,
} from '@/lib/bff/reception-guard';
import { getServerEnv } from '@/lib/env';

const walkInCheckInBodySchema = z.object({
  serviceId: z.string().trim().min(1).optional(),
  customerPhone: z
    .string()
    .trim()
    .regex(/^[0-9]{10}$/, 'Số điện thoại phải gồm đúng 10 chữ số.')
    .refine(
      (value) => value !== '0000000000',
      'Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).'
    ),
  customerName: z.string().trim().max(150, 'Họ tên không vượt quá 150 ký tự.').optional(),
  receptionQrToken: z.unknown(),
});

/**
 * Public Walk-In Check-In BFF route (`POST /api/public/[tenantSlug]/check-in/walk-in`).
 * Enforces Ticket 01 Reception Point pre-flight guard before calling backend,
 * rejects placeholder phones (`0000000000`), runs post-issuance telemetry
 * assertion, and strips PII from the returned Queue Ticket.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenantSlug: string }> }
) {
  const csrfError = enforceCsrfProtection(request);
  if (csrfError) {
    return csrfError;
  }

  const { tenantSlug } = await params;
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Mã cơ sở không hợp lệ.');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu gửi lên không hợp lệ.');
  }

  // Enforce Ticket 01 Reception Point guard before any other validation or backend call.
  const rawToken =
    typeof rawBody === 'object' && rawBody !== null
      ? (rawBody as Record<string, unknown>).receptionQrToken
      : undefined;
  const guard = enforceReceptionPointToken(rawToken);
  if (!guard.ok) {
    return guard.response;
  }

  const parsedBody = walkInCheckInBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsedBody.error.issues) {
      const key = String(issue.path[0] ?? 'customerPhone');
      if (!fieldErrors[key]) {
        fieldErrors[key] = issue.message;
      }
    }
    return buildBffErrorResponse(
      400,
      'SYS_002',
      'Vui lòng kiểm tra lại thông tin số điện thoại và dịch vụ.',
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
      'Nền tảng lấy số trực tiếp chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/check-in/walk-in`, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Tenant-Code': parsedTenantCode.data,
      },
      body: JSON.stringify({
        ...(parsedBody.data.serviceId ? { serviceId: parsedBody.data.serviceId } : {}),
        customerPhone: parsedBody.data.customerPhone,
        ...(parsedBody.data.customerName ? { customerName: parsedBody.data.customerName } : {}),
        receptionQrToken: guard.receptionQrToken,
      }),
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến nền tảng lấy số trực tiếp. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi phát hành phiếu không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    if (mapped.errorCode === 'CHECKIN_005') {
      return buildBffErrorResponse(
        400,
        'CHECKIN_005',
        'Mã QR điểm tiếp đón đã hết hạn. Vui lòng quét lại mã mới nhất tại quầy.'
      );
    }

    if (mapped.errorCode === 'TICKET_015') {
      return buildBffErrorResponse(
        409,
        'TICKET_015',
        'Số điện thoại này hiện đã có phiếu thứ tự đang hoạt động cho dịch vụ đã chọn.'
      );
    }

    if (mapped.errorCode === 'TICKET_011') {
      return buildBffErrorResponse(
        400,
        'TICKET_011',
        'Hiện chưa thể lấy số trực tiếp cho dịch vụ này.'
      );
    }

    if (mapped.errorCode === 'CHECKIN_003') {
      return buildBffErrorResponse(
        400,
        'CHECKIN_003',
        'Điểm tiếp đón hiện đang tạm ngưng. Vui lòng thử lại sau hoặc nhờ nhân viên quầy hỗ trợ.'
      );
    }

    if (mapped.errorCode === 'CHECKIN_004' || mapped.errorCode === 'CHECKIN_001') {
      return buildBffErrorResponse(
        mapped.status,
        mapped.errorCode,
        'Mã QR điểm tiếp đón không hợp lệ. Vui lòng quét lại mã tại quầy.'
      );
    }

    return buildMappedBackendErrorResponse({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  const rawTicket = envelope ? envelope.data : payload;

  // Ticket 01 post-issuance telemetry assertion (non-blocking).
  assertIssuedTicketReceptionPoint(rawTicket, {
    path: 'POST /api/v1/public/check-in/walk-in',
    tenantCode: parsedTenantCode.data,
  });

  const projected = projectPublicTicketResponse(rawTicket);
  if (!projected) {
    return buildBffErrorResponse(
      502,
      'SYS_001',
      'Phản hồi phát hành phiếu không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  return NextResponse.json(
    {
      success: true,
      data: projected,
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
