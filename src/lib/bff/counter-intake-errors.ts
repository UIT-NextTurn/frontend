import type { NextResponse } from 'next/server';

import { BOOKING_DOMAIN_ERROR_CATALOG } from '@/features/booking/booking-bff-errors';
import type { MapBackendErrorInput, MappedBackendError } from '@/lib/bff/envelope';

import {
  buildCounterDomainErrorResponse,
  mapCounterDomainErrorEnvelope,
  type BuildCounterDomainErrorOptions,
} from './counter-domain-errors';
import { COUNTER_QUEUE_ERROR_MESSAGES } from './counter-queue-errors';

const SHARED_QUEUE_REASSIGNMENT_ERROR_MESSAGES: Record<string, string> = {
  QUEUE_009: COUNTER_QUEUE_ERROR_MESSAGES.QUEUE_009,
  QUEUE_010: COUNTER_QUEUE_ERROR_MESSAGES.QUEUE_010,
  QUEUE_012: COUNTER_QUEUE_ERROR_MESSAGES.QUEUE_012,
  QUEUE_013: COUNTER_QUEUE_ERROR_MESSAGES.QUEUE_013,
  QUEUE_014: COUNTER_QUEUE_ERROR_MESSAGES.QUEUE_014,
};

const BOOKING_DOMAIN_ERROR_MESSAGES: Record<string, string> = Object.fromEntries(
  Object.entries(BOOKING_DOMAIN_ERROR_CATALOG).map(([code, entry]) => [code, entry.message])
);

/**
 * Plain Vietnamese recovery copy for Counter Staff desk intake, Appointment
 * check-in, and Appointment lookup mutations. Raw machine error codes stay in
 * `errorCode` only; UI-facing messages and field errors never expose them.
 */
export const COUNTER_INTAKE_ERROR_MESSAGES: Record<string, string> = {
  APPT_001:
    'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn hoặc mã QR lịch hẹn.',
  APPT_013:
    'Lịch hẹn hiện tại không ở trạng thái cho phép check-in. Vui lòng kiểm tra lại trạng thái lịch hẹn.',
  CHECKIN_001: 'Mã QR điểm tiếp đón không hợp lệ. Vui lòng chọn lại Điểm tiếp đón.',
  CHECKIN_003:
    'Điểm tiếp đón hiện đang tạm ngưng. Vui lòng chọn Điểm tiếp đón khác đang hoạt động hoặc thử lại sau.',
  CHECKIN_004: 'Mã QR điểm tiếp đón không hợp lệ. Vui lòng chọn lại Điểm tiếp đón.',
  CHECKIN_005: 'Mã QR điểm tiếp đón đã hết hạn. Vui lòng thử lại để lấy mã mới tại quầy.',
  TICKET_010:
    'Dịch vụ không tồn tại hoặc hiện đang tạm ngưng tiếp nhận. Vui lòng chọn dịch vụ khác đang hoạt động.',
  TICKET_011:
    'Hiện chưa thể lấy số trực tiếp cho dịch vụ này vì đã hết lượt tiếp nhận hoặc ngoài ca làm việc.',
  TICKET_012:
    'Chưa đến thời điểm check-in cho lịch hẹn này. Có thể check-in sớm tối đa 15 phút trước giờ hẹn.',
  TICKET_013:
    'Lịch hẹn đã quá khung giờ check-in và được ghi nhận vắng mặt. Có thể chuyển sang lấy số vãng lai cho dịch vụ này.',
  TICKET_014:
    'Lịch hẹn này không diễn ra trong ngày hôm nay nên chưa thể check-in lấy phiếu thứ tự. Vui lòng kiểm tra lại ngày hẹn của khách.',
  TICKET_015: 'Số điện thoại này hiện đã có phiếu thứ tự đang hoạt động cho dịch vụ đã chọn.',
  TICKET_016:
    'Nền tảng cấp phiếu thứ tự đang xử lý nhiều yêu cầu cùng lúc. Vui lòng thử lại sau giây lát.',
  TICKET_017:
    'Cơ sở đã đạt hạn ngạch phát hành phiếu thứ tự trong ngày hôm nay. Vui lòng liên hệ quản trị viên cơ sở để nâng hạn ngạch.',
  QUEUE_006:
    'Lịch hẹn này đã có phiếu thứ tự đang hoạt động trong hàng đợi. Vui lòng kiểm tra lại danh sách hàng đợi.',
  ...SHARED_QUEUE_REASSIGNMENT_ERROR_MESSAGES,
  SERVICE_MISMATCH_WITH_RECEPTION:
    'Dịch vụ đã chọn không khớp với Điểm tiếp đón. Vui lòng chọn dịch vụ gắn với Điểm tiếp đón.',
};

/**
 * Maps a failed Counter intake backend call into a plain Vietnamese recovery
 * envelope, rewriting `chuyên viên` to `Điểm phục vụ` and stripping raw error
 * codes from UI-facing text.
 */
export function mapCounterIntakeErrorEnvelope(input: MapBackendErrorInput): MappedBackendError {
  return mapCounterDomainErrorEnvelope(input, COUNTER_INTAKE_ERROR_MESSAGES);
}

export type BuildCounterIntakeErrorOptions = BuildCounterDomainErrorOptions;

/**
 * Builds the BFF JSON error response for Counter intake and Appointment
 * check-in mutations.
 */
export function buildCounterIntakeErrorResponse(
  input: MapBackendErrorInput,
  options: BuildCounterIntakeErrorOptions = {}
): NextResponse {
  return buildCounterDomainErrorResponse(input, COUNTER_INTAKE_ERROR_MESSAGES, options);
}

/**
 * Plain Vietnamese recovery copy for Counter Staff Appointment cancel and
 * reschedule mutations. Falls back to `BOOKING_DOMAIN_ERROR_CATALOG` for shared
 * domain codes (such as `APPT_013` and `APPT_017`) while overriding
 * Customer-facing codes with Counter Staff-appropriate copy.
 */
export const COUNTER_APPOINTMENT_MUTATION_ERROR_MESSAGES: Record<string, string> = {
  ...BOOKING_DOMAIN_ERROR_MESSAGES,
  APPT_001: 'Không tìm thấy lịch hẹn phù hợp. Vui lòng làm mới danh sách lịch hẹn và thử lại.',
  APPT_002:
    'Khung giờ đã chọn hiện không còn chỗ trống hoặc đang được giữ chỗ. Vui lòng chọn khung giờ trống khác.',
  CAL_013: 'Khung giờ đã chọn không còn khả dụng. Vui lòng chọn khung giờ trống khác.',
  CAL_014:
    'Khung giờ đã chọn hiện không còn chỗ trống hoặc đang được giữ chỗ. Vui lòng chọn khung giờ trống khác.',
  APPT_003:
    'Ngày hẹn nằm ngoài phạm vi mở lịch của cơ sở. Vui lòng chọn khung giờ trong phạm vi lịch mở.',
  APPT_007: 'Lịch hẹn đã quá thời hạn hủy hoặc đổi theo quy định của cơ sở nên không thể thay đổi.',
  ...SHARED_QUEUE_REASSIGNMENT_ERROR_MESSAGES,
};

/**
 * Maps a failed Counter Staff Appointment cancel or reschedule backend call
 * into a plain Vietnamese recovery envelope.
 */
export function mapCounterAppointmentMutationErrorEnvelope(
  input: MapBackendErrorInput
): MappedBackendError {
  return mapCounterDomainErrorEnvelope(input, COUNTER_APPOINTMENT_MUTATION_ERROR_MESSAGES);
}

/**
 * Builds the BFF JSON error response for Counter Staff Appointment cancel and
 * reschedule mutations.
 */
export function buildCounterAppointmentMutationErrorResponse(
  input: MapBackendErrorInput,
  options: BuildCounterIntakeErrorOptions = {}
): NextResponse {
  return buildCounterDomainErrorResponse(
    input,
    COUNTER_APPOINTMENT_MUTATION_ERROR_MESSAGES,
    options
  );
}
