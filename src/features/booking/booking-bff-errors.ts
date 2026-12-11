import { NextResponse } from 'next/server';

import {
  mapBackendErrorEnvelope,
  type MapBackendErrorInput,
  type MappedBackendError,
} from '@/lib/bff/envelope';

const BOOKING_DOMAIN_ERROR_CATALOG: Record<string, { status: number; message: string }> = {
  APPT_001: {
    status: 404,
    message: 'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.',
  },
  APPT_002: {
    status: 409,
    message: 'Khung giờ này vừa được giữ chỗ bởi khách khác. Chọn khung giờ liền kề bên dưới.',
  },
  CAL_014: {
    status: 409,
    message: 'Khung giờ này vừa được giữ chỗ bởi khách khác. Chọn khung giờ liền kề bên dưới.',
  },
  APPT_003: {
    status: 400,
    message: 'Ngày bạn chọn nằm ngoài phạm vi mở lịch của cơ sở. Vui lòng chọn ngày khác.',
  },
  APPT_007: {
    status: 400,
    message:
      'Đã quá thời hạn hủy hoặc đổi lịch hẹn theo quy định của cơ sở. Vui lòng liên hệ trực tiếp cơ sở.',
  },
  APPT_008: {
    status: 409,
    message: 'Số điện thoại này đã có lịch hẹn cho khung giờ này.',
  },
  APPT_009: {
    status: 404,
    message: 'Dịch vụ hiện không còn khung giờ trống cho ngày đã chọn. Vui lòng chọn ngày khác.',
  },
  APPT_010: {
    status: 400,
    message: 'Thời gian giữ chỗ đã hết hạn. Vui lòng chọn lại khung giờ để tiếp tục.',
  },
  CAL_016: {
    status: 400,
    message: 'Thời gian giữ chỗ đã hết hạn. Vui lòng chọn lại khung giờ để tiếp tục.',
  },
  APPT_011: {
    status: 400,
    message: 'Phiên giữ chỗ không còn hợp lệ. Vui lòng chọn lại khung giờ để tiếp tục.',
  },
  CAL_015: {
    status: 400,
    message: 'Phiên giữ chỗ không còn hợp lệ. Vui lòng chọn lại khung giờ để tiếp tục.',
  },
  APPT_012: {
    status: 400,
    message:
      'Khung giờ này chưa đáp ứng thời gian đặt trước tối thiểu của cơ sở. Vui lòng chọn khung giờ muộn hơn.',
  },
  APPT_013: {
    status: 400,
    message: 'Lịch hẹn hiện tại không ở trạng thái cho phép thay đổi.',
  },
  APPT_014: {
    status: 400,
    message: 'Thông tin đặt lịch chưa hợp lệ. Vui lòng kiểm tra lại và thử lại.',
  },
  APPT_016: {
    status: 400,
    message: 'Cơ sở hiện không hỗ trợ chọn điểm phục vụ. Vui lòng chọn Để cơ sở sắp xếp.',
  },
  APPT_017: {
    status: 400,
    message:
      'Điểm phục vụ bạn chọn hiện không khả dụng cho khung giờ này. Vui lòng chọn điểm phục vụ khác hoặc chọn Để cơ sở sắp xếp.',
  },
};

/**
 * Resolves plain Vietnamese copy for a booking or calendar error code without
 * exposing internal codes to end users.
 */
export function bookingErrorMessageForCode(errorCode: string): string | undefined {
  return BOOKING_DOMAIN_ERROR_CATALOG[errorCode]?.message;
}

/**
 * Maps backend appointment and slot errors onto safe Vietnamese recovery
 * envelopes while preserving `SYS_002` field errors and `Retry-After`.
 */
export function mapBookingBackendError(input: MapBackendErrorInput): MappedBackendError {
  const baseMapped = mapBackendErrorEnvelope(input);
  const domainEntry = BOOKING_DOMAIN_ERROR_CATALOG[baseMapped.errorCode];
  if (domainEntry) {
    return {
      ...baseMapped,
      status: input.upstreamStatus >= 400 ? input.upstreamStatus : domainEntry.status,
      message: domainEntry.message,
      recognized: true,
    };
  }

  return baseMapped;
}

/**
 * Builds a NextResponse from an upstream booking failure with mapped Vietnamese
 * copy, optional `data` field errors, and `Retry-After` headers.
 */
export function buildMappedBookingErrorResponse(input: MapBackendErrorInput): NextResponse {
  const mapped = mapBookingBackendError(input);
  const body: Record<string, unknown> = {
    success: false,
    errorCode: mapped.errorCode,
    message: mapped.message,
  };

  if (mapped.data) {
    body.data = mapped.data;
  }

  const response = NextResponse.json(body, { status: mapped.status });
  if (mapped.retryAfterSeconds !== undefined) {
    response.headers.set('Retry-After', String(mapped.retryAfterSeconds));
  }
  return response;
}
