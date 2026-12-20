import type { NextResponse } from 'next/server';

import type { MapBackendErrorInput, MappedBackendError } from '@/lib/bff/envelope';

import {
  buildCounterDomainErrorResponse,
  mapCounterDomainErrorEnvelope,
} from './counter-domain-errors';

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
  return mapCounterDomainErrorEnvelope(input, COUNTER_QUEUE_ERROR_MESSAGES);
}

/**
 * Builds the BFF JSON error response for Counter Queue reads and transitions.
 */
export function buildCounterQueueErrorResponse(input: MapBackendErrorInput): NextResponse {
  return buildCounterDomainErrorResponse(input, COUNTER_QUEUE_ERROR_MESSAGES);
}
