import type { NextResponse } from 'next/server';

import {
  backendErrorEnvelopeSchema,
  buildBffErrorResponse,
  mapBackendErrorEnvelope,
  type MapBackendErrorInput,
  type MappedBackendError,
} from '@/lib/bff/envelope';

import {
  rewriteFieldErrorsServicePointCopy,
  rewriteServicePointCopy,
  sanitizeCounterErrorText,
} from './counter-error-copy';

/**
 * Plain Vietnamese recovery copy for Counter Staff desk intake, Appointment
 * check-in, and Appointment lookup mutations. Raw machine error codes stay in
 * `errorCode` only; UI-facing messages and field errors never expose them.
 */
export const COUNTER_INTAKE_ERROR_MESSAGES: Record<string, string> = {
  CHECKIN_001: 'Mã QR điểm tiếp đón không hợp lệ. Vui lòng chọn lại Điểm tiếp đón.',
  CHECKIN_003:
    'Điểm tiếp đón hiện đang tạm ngưng. Vui lòng chọn Điểm tiếp đón khác đang hoạt động hoặc thử lại sau.',
  CHECKIN_004: 'Mã QR điểm tiếp đón không hợp lệ. Vui lòng chọn lại Điểm tiếp đón.',
  CHECKIN_005: 'Mã QR điểm tiếp đón đã hết hạn. Vui lòng thử lại để lấy mã mới tại quầy.',
  TICKET_011:
    'Hiện chưa thể lấy số trực tiếp cho dịch vụ này vì đã hết lượt tiếp nhận hoặc ngoài ca làm việc.',
  TICKET_012:
    'Chưa đến thời điểm check-in cho lịch hẹn này. Có thể check-in sớm tối đa 15 phút trước giờ hẹn.',
  TICKET_013:
    'Lịch hẹn đã quá khung giờ check-in và được ghi nhận vắng mặt. Có thể chuyển sang lấy số vãng lai cho dịch vụ này.',
  TICKET_015: 'Số điện thoại này hiện đã có phiếu thứ tự đang hoạt động cho dịch vụ đã chọn.',
  SERVICE_MISMATCH_WITH_RECEPTION:
    'Dịch vụ đã chọn không khớp với Điểm tiếp đón. Vui lòng chọn dịch vụ gắn với Điểm tiếp đón.',
};

/**
 * Maps a failed Counter intake backend call into a plain Vietnamese recovery
 * envelope, rewriting `chuyên viên` to `Điểm phục vụ` and stripping raw error
 * codes from UI-facing text.
 */
export function mapCounterIntakeErrorEnvelope(input: MapBackendErrorInput): MappedBackendError {
  const mapped = mapBackendErrorEnvelope(input);
  const envelope = backendErrorEnvelopeSchema.safeParse(input.payload);
  const rawCode = envelope.success ? envelope.data.errorCode : undefined;
  const rawMessage =
    envelope.success && typeof envelope.data.message === 'string'
      ? envelope.data.message
      : undefined;

  const domainMessage =
    rawCode && Object.prototype.hasOwnProperty.call(COUNTER_INTAKE_ERROR_MESSAGES, rawCode)
      ? COUNTER_INTAKE_ERROR_MESSAGES[rawCode]
      : undefined;

  const trimmedRaw = rawMessage?.trim() ?? '';
  const rewrittenRaw = trimmedRaw ? rewriteServicePointCopy(trimmedRaw) : '';
  const rawWasRewritten = rewrittenRaw.length > 0 && rewrittenRaw !== trimmedRaw;
  const candidate = domainMessage ?? (rawWasRewritten ? rewrittenRaw : mapped.message);
  const message = sanitizeCounterErrorText(candidate) || mapped.message;
  const data = rewriteFieldErrorsServicePointCopy(mapped.data);

  return {
    ...mapped,
    message,
    ...(data ? { data } : {}),
  };
}

export interface BuildCounterIntakeErrorOptions {
  status?: number;
  extra?: Record<string, unknown>;
}

/**
 * Builds the BFF JSON error response for Counter intake and Appointment
 * lookup mutations.
 */
export function buildCounterIntakeErrorResponse(
  input: MapBackendErrorInput,
  options: BuildCounterIntakeErrorOptions = {}
): NextResponse {
  const mapped = mapCounterIntakeErrorEnvelope(input);
  const response = buildBffErrorResponse(
    options.status ?? mapped.status,
    mapped.errorCode,
    mapped.message,
    {
      ...(mapped.data ? { data: mapped.data } : {}),
      ...(options.extra ?? {}),
    }
  );

  if (mapped.retryAfterSeconds !== undefined) {
    response.headers.set('Retry-After', String(mapped.retryAfterSeconds));
  }
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
