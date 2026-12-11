/** @jest-environment node */

import { bookingErrorMessageForCode, mapBookingBackendError } from './booking-bff-errors';

const INTERNAL_CODE_PATTERN =
  /\b(?:SYS|AUTH|TENANT|STF|SVC|CAL|APPT|TICKET|QUEUE|COUNTER|CHECKIN|FEEDBACK|NOTIF|DASH|ADMIN)_\d{3}\b/;

describe('booking-bff-errors', () => {
  it.each([
    ['APPT_001', 404, 'không tìm thấy'],
    ['APPT_009', 404, 'không còn khung giờ'],
    ['APPT_002', 409, 'giữ chỗ bởi khách khác'],
    ['CAL_014', 409, 'giữ chỗ bởi khách khác'],
    ['APPT_003', 400, 'ngoài phạm vi'],
    ['APPT_007', 400, 'quá thời hạn'],
    ['APPT_008', 409, 'đã có lịch hẹn'],
    ['APPT_010', 400, 'hết hạn'],
    ['CAL_016', 400, 'hết hạn'],
    ['APPT_011', 400, 'giữ chỗ'],
    ['CAL_015', 400, 'giữ chỗ'],
    ['APPT_012', 400, 'đặt trước tối thiểu'],
    ['APPT_013', 400, 'trạng thái cho phép'],
    ['APPT_014', 400, 'chưa hợp lệ'],
    ['APPT_016', 400, 'Để cơ sở sắp xếp'],
    ['APPT_017', 400, 'Điểm phục vụ'],
  ])(
    'maps %s to plain Vietnamese recovery copy without exposing internal codes',
    (errorCode, upstreamStatus, expectedSnippet) => {
      const mapped = mapBookingBackendError({
        upstreamStatus,
        payload: {
          success: false,
          errorCode,
          message: `Raw backend message containing ${errorCode}`,
        },
      });

      expect(mapped.status).toBe(upstreamStatus);
      expect(mapped.errorCode).toBe(errorCode);
      expect(mapped.message.toLowerCase()).toContain(expectedSnippet.toLowerCase());
      expect(mapped.message).not.toMatch(INTERNAL_CODE_PATTERN);
      expect(bookingErrorMessageForCode(errorCode)).toBe(mapped.message);
    }
  );

  it('preserves SYS_002 field error map for React Hook Form integration', () => {
    const mapped = mapBookingBackendError({
      upstreamStatus: 400,
      payload: {
        success: false,
        errorCode: 'SYS_002',
        message: 'Validation failed',
        data: {
          customerPhone: 'Số điện thoại phải gồm đúng 10 chữ số',
          notes: 'Ghi chú tối đa 255 ký tự',
        },
      },
    });

    expect(mapped.status).toBe(400);
    expect(mapped.errorCode).toBe('SYS_002');
    expect(mapped.data).toEqual({
      customerPhone: 'Số điện thoại phải gồm đúng 10 chữ số',
      notes: 'Ghi chú tối đa 255 ký tự',
    });
    expect(mapped.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });
});
