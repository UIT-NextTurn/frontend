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
 * Queue-specific Vietnamese recovery copy mapped from Counter Queue FSM error
 * codes. Intake error codes live in a separate Wave 5 module to avoid churn.
 */
export const COUNTER_QUEUE_ERROR_MESSAGES: Record<string, string> = {
  QUEUE_008:
    'Hàng đợi hiện không có khách đang chờ để gọi số. Vui lòng kiểm tra lại dịch vụ đã chọn.',
  QUEUE_009:
    'Các Điểm phục vụ của dịch vụ này đang bận. Vui lòng đợi một lượt phục vụ hoàn tất rồi gọi số tiếp theo.',
  QUEUE_010:
    'Điểm phục vụ đã chọn hiện không khả dụng hoặc đang phục vụ khách khác. Vui lòng chọn Điểm phục vụ khác hoặc dùng Tự động cân bằng.',
  QUEUE_011: 'Chỉ có thể đánh dấu vắng mặt sau khi đã gọi lại ít nhất 3 lần hoặc chờ quá 3 phút.',
  QUEUE_012:
    'Phiếu thứ tự đã được thay đổi bởi thao tác khác. Vui lòng kiểm tra lại trạng thái mới nhất trước khi thực hiện.',
  COUNTER_007:
    'Bạn đang có một lượt gọi chưa xử lý xong. Vui lòng xử lý xong lượt hiện tại trước khi gọi số tiếp theo.',
  SYS_002: 'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.',
  SYS_006: 'Thông tin lọc hoặc tham số không hợp lệ. Vui lòng kiểm tra lại và thử lại.',
};

/**
 * Maps a failed Counter Queue BFF proxy call into a plain Vietnamese recovery
 * error. Raw error codes stay in the machine `errorCode` field only; UI-facing
 * messages and field errors are rewritten and stripped of raw codes.
 */
export function mapCounterQueueErrorEnvelope(input: MapBackendErrorInput): MappedBackendError {
  const mapped = mapBackendErrorEnvelope(input);
  const envelope = backendErrorEnvelopeSchema.safeParse(input.payload);
  const rawCode = envelope.success ? envelope.data.errorCode : undefined;
  const rawMessage =
    envelope.success && typeof envelope.data.message === 'string'
      ? envelope.data.message
      : undefined;

  const domainMessage =
    rawCode && Object.prototype.hasOwnProperty.call(COUNTER_QUEUE_ERROR_MESSAGES, rawCode)
      ? COUNTER_QUEUE_ERROR_MESSAGES[rawCode]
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

/**
 * Builds the BFF JSON error response for Counter Queue reads and transitions.
 */
export function buildCounterQueueErrorResponse(input: MapBackendErrorInput): NextResponse {
  const mapped = mapCounterQueueErrorEnvelope(input);
  const response = buildBffErrorResponse(
    mapped.status,
    mapped.errorCode,
    mapped.message,
    mapped.data ? { data: mapped.data } : undefined
  );

  if (mapped.retryAfterSeconds !== undefined) {
    response.headers.set('Retry-After', String(mapped.retryAfterSeconds));
  }
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
