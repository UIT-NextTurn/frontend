import { z } from 'zod';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { buildPublicProxyErrorResponse, proxyPublicBackend } from '@/lib/bff/public-backend-proxy';
import {
  buildIssuedPublicTicketResponse,
  enforceReceptionPointTokenFromBody,
  mapPublicCheckInErrorResponse,
} from '@/lib/bff/public-check-in';
import { isRecord, readString } from '@/lib/sse/projection';

const appointmentCheckInBodySchema = z.object({
  appointmentId: z.string().trim().optional(),
  qrToken: z.string().trim().optional(),
  receptionQrToken: z.unknown(),
});

/**
 * Public Appointment Check-In BFF route (`POST /api/public/[tenantSlug]/check-in/appointment`).
 * Enforces Ticket 01 Reception Point pre-flight guard before body validation
 * and backend fetch, post-issuance telemetry assertion, and strict PII stripping.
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

  // Ticket 01 shared Reception Point pre-flight guard (runs before body validation and backend fetch).
  const guard = enforceReceptionPointTokenFromBody(rawBody);
  if (!guard.ok) {
    return guard.response;
  }

  const parsedBody = appointmentCheckInBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return buildBffErrorResponse(400, 'SYS_002', 'Vui lòng kiểm tra lại thông tin lịch hẹn.');
  }

  const appointmentId = parsedBody.data.appointmentId?.trim() || undefined;
  const qrToken = parsedBody.data.qrToken?.trim() || undefined;
  if (!appointmentId && !qrToken) {
    return buildBffErrorResponse(400, 'SYS_002', 'Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.', {
      data: { appointmentId: 'Vui lòng nhập mã lịch hẹn.' },
    });
  }

  const proxied = await proxyPublicBackend({
    path: '/api/v1/public/check-in/appointment',
    method: 'POST',
    tenantCode: parsedTenantCode.data,
    body: {
      ...(appointmentId ? { appointmentId } : {}),
      ...(qrToken ? { qrToken } : {}),
      receptionQrToken: guard.receptionQrToken,
    },
    messages: {
      configError: 'Nền tảng tiếp đón chưa sẵn sàng. Vui lòng thử lại sau.',
      networkError: 'Không thể kết nối đến nền tảng tiếp đón. Vui lòng thử lại sau.',
      invalidJson: 'Phản hồi check-in không hợp lệ. Vui lòng thử lại sau.',
    },
  });
  if (!proxied.ok) {
    return buildPublicProxyErrorResponse(proxied, (upstream) =>
      mapPublicCheckInErrorResponse(upstream, (mapped, failure) => {
        const rawData =
          isRecord(failure.payload) && isRecord(failure.payload.data) ? failure.payload.data : null;

        const slotStartAt = rawData ? readString(rawData, 'slotStartAt') : null;
        const slotStart = slotStartAt ?? (rawData ? readString(rawData, 'slotStart') : null);
        const checkInWindowMeta = {
          currentDateTime: rawData ? readString(rawData, 'currentDateTime') : null,
          earliestCheckInAt: rawData ? readString(rawData, 'earliestCheckInAt') : null,
          latestCheckInAt: rawData ? readString(rawData, 'latestCheckInAt') : null,
          slotStartAt,
          slotStart,
          serviceId: rawData ? readString(rawData, 'serviceId') : null,
        };

        if (mapped.errorCode === 'TICKET_012') {
          return buildBffErrorResponse(
            400,
            'TICKET_012',
            'Chưa đến thời điểm check-in cho lịch hẹn này. Bạn có thể check-in trước giờ hẹn tối đa 15 phút.',
            {
              meta: checkInWindowMeta,
            }
          );
        }

        if (mapped.errorCode === 'TICKET_013') {
          return buildBffErrorResponse(
            400,
            'TICKET_013',
            'Lịch hẹn đã quá khung giờ check-in và được ghi nhận vắng mặt. Bạn có thể lấy số vãng lai bên dưới hoặc nhờ nhân viên quầy hỗ trợ.',
            {
              meta: checkInWindowMeta,
            }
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

        return null;
      })
    );
  }

  return buildIssuedPublicTicketResponse(proxied.payload, {
    path: 'POST /api/v1/public/check-in/appointment',
    tenantCode: parsedTenantCode.data,
  });
}
