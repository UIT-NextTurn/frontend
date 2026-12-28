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
import { isRecord, readString } from '@/lib/sse/projection';

const appointmentCheckInBodySchema = z.object({
  appointmentId: z.string().trim().optional(),
  qrToken: z.string().trim().optional(),
  receptionQrToken: z.unknown(),
});

/**
 * Public Appointment Check-In BFF route (`POST /api/public/[tenantSlug]/check-in/appointment`).
 * Enforces Ticket 01 Reception Point pre-flight guard before calling backend,
 * post-issuance telemetry assertion, and strict PII stripping.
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

  const parsedBody = appointmentCheckInBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Vui lòng kiểm tra lại thông tin lịch hẹn.');
  }

  // Ticket 01 shared Reception Point pre-flight guard (runs before any backend fetch).
  const guard = enforceReceptionPointToken(parsedBody.data.receptionQrToken);
  if (!guard.ok) {
    return guard.response;
  }

  const appointmentId = parsedBody.data.appointmentId?.trim() || undefined;
  const qrToken = parsedBody.data.qrToken?.trim() || undefined;
  if (!appointmentId && !qrToken) {
    return buildBffErrorResponse(400, 'SYS_002', 'Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.', {
      data: { appointmentId: 'Vui lòng nhập mã lịch hẹn.' },
    });
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Nền tảng tiếp đón chưa sẵn sàng. Vui lòng thử lại sau.'
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/check-in/appointment`, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Tenant-Code': parsedTenantCode.data,
      },
      body: JSON.stringify({
        ...(appointmentId ? { appointmentId } : {}),
        ...(qrToken ? { qrToken } : {}),
        receptionQrToken: guard.receptionQrToken,
      }),
    });
  } catch {
    return buildBffErrorResponse(
      503,
      'SYS_001',
      'Không thể kết nối đến nền tảng tiếp đón. Vui lòng thử lại sau.'
    );
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return buildBffErrorResponse(
      upstream.status === 503 ? 503 : 502,
      'SYS_001',
      'Phản hồi check-in không hợp lệ. Vui lòng thử lại sau.'
    );
  }

  if (!upstream.ok) {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    });

    const rawData = isRecord(payload) && isRecord(payload.data) ? payload.data : null;

    if (mapped.errorCode === 'CHECKIN_005') {
      return buildBffErrorResponse(
        400,
        'CHECKIN_005',
        'Mã QR điểm tiếp đón đã hết hạn. Vui lòng quét lại mã mới nhất tại quầy.'
      );
    }

    if (mapped.errorCode === 'TICKET_012') {
      return buildBffErrorResponse(
        400,
        'TICKET_012',
        'Chưa đến thời điểm check-in cho lịch hẹn này. Bạn có thể check-in trước giờ hẹn tối đa 15 phút.',
        {
          meta: {
            slotStart: rawData ? readString(rawData, 'slotStart') : null,
            earliestCheckInAt: rawData ? readString(rawData, 'earliestCheckInAt') : null,
            serviceId: rawData ? readString(rawData, 'serviceId') : null,
          },
        }
      );
    }

    if (mapped.errorCode === 'TICKET_013') {
      return buildBffErrorResponse(
        400,
        'TICKET_013',
        'Lịch hẹn đã quá khung giờ check-in và được ghi nhận vắng mặt. Bạn có thể lấy số vãng lai bên dưới hoặc nhờ nhân viên quầy hỗ trợ.',
        {
          meta: {
            serviceId: rawData ? readString(rawData, 'serviceId') : null,
          },
        }
      );
    }

    if (mapped.errorCode === 'CHECKIN_003') {
      return buildBffErrorResponse(
        400,
        'CHECKIN_003',
        'Điểm tiếp đón hiện đang tạm ngưng. Vui lòng thử lại sau hoặc nhờ nhân viên quầy hỗ trợ.'
      );
    }

    if (mapped.errorCode === 'APPT_001') {
      return buildBffErrorResponse(
        404,
        'APPT_001',
        'Không tìm thấy lịch hẹn phù hợp hoặc lịch hẹn đã bị hủy. Vui lòng kiểm tra lại mã lịch hẹn hoặc nhờ nhân viên quầy hỗ trợ.'
      );
    }

    if (mapped.errorCode === 'APPT_013') {
      return buildBffErrorResponse(
        400,
        'APPT_013',
        'Lịch hẹn này hiện không ở trạng thái cho phép check-in. Vui lòng kiểm tra lại thông tin lịch hẹn hoặc nhờ nhân viên quầy hỗ trợ.'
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
    path: 'POST /api/v1/public/check-in/appointment',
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
