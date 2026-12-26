/** @jest-environment node */

import {
  COUNTER_INTAKE_ERROR_MESSAGES,
  buildCounterIntakeErrorResponse,
  mapCounterIntakeErrorEnvelope,
} from './counter-intake-errors';

function backendError(errorCode: string, message: string, data?: unknown) {
  return {
    success: false,
    errorCode,
    message,
    ...(data !== undefined ? { data } : {}),
  };
}

describe('counter-intake-errors', () => {
  it.each([
    ['APPT_001', 404, 'Không tìm thấy lịch hẹn'],
    ['APPT_013', 400, 'không ở trạng thái cho phép check-in'],
    ['CHECKIN_003', 400, 'tạm ngưng'],
    ['CHECKIN_005', 400, 'hết hạn'],
    ['TICKET_011', 400, 'chưa thể lấy số'],
    ['TICKET_012', 400, '15 phút'],
    ['TICKET_013', 400, 'vãng lai'],
    ['TICKET_015', 409, 'đang hoạt động'],
    ['SERVICE_MISMATCH_WITH_RECEPTION', 400, 'không khớp'],
  ] as const)(
    'maps %s to plain Vietnamese recovery copy without exposing the raw code',
    (errorCode, upstreamStatus, expectedFragment) => {
      const mapped = mapCounterIntakeErrorEnvelope({
        upstreamStatus,
        payload: backendError(errorCode, `Raw backend message for ${errorCode}`),
      });

      expect(mapped.errorCode).toBe(errorCode);
      expect(mapped.message).toBe(COUNTER_INTAKE_ERROR_MESSAGES[errorCode]);
      expect(mapped.message).toContain(expectedFragment);
      expect(mapped.message).not.toContain(errorCode);
      expect(mapped.message).not.toMatch(/\b[A-Z][A-Z0-9]*_\d{3}\b/);
    }
  );

  it('rewrites chuyên viên to Điểm phục vụ in fallback messages and field errors', () => {
    const mapped = mapCounterIntakeErrorEnvelope({
      upstreamStatus: 400,
      payload: backendError('SYS_002', 'Chuyên viên không được trống', {
        serviceId: 'Chuyên viên không tồn tại',
      }),
    });

    expect(mapped.message).not.toMatch(/chuyên viên/i);
    expect(mapped.message.toLowerCase()).toContain('điểm phục vụ');
    expect(mapped.data).toEqual({ serviceId: 'Điểm phục vụ không tồn tại' });
  });

  it('uses rewritten raw backend copy when no catalog entry exists and strips raw codes', () => {
    const mapped = mapCounterIntakeErrorEnvelope({
      upstreamStatus: 409,
      payload: backendError('APPT_999', 'Chuyên viên/APPT_999 đang bận'),
    });

    expect(mapped.message).toBe('Điểm phục vụ/ đang bận');
    expect(mapped.message).not.toContain('chuyên viên');
    expect(mapped.message).not.toContain('APPT_999');
  });

  it('falls back to the standardized envelope message when raw copy is unchanged', () => {
    const mapped = mapCounterIntakeErrorEnvelope({
      upstreamStatus: 404,
      payload: backendError('UNKNOWN_404', 'Không tìm thấy'),
    });

    expect(mapped.message).toBe('Không tìm thấy dữ liệu yêu cầu.');
    expect(mapped.message).not.toContain('UNKNOWN_404');
  });

  it('builds BFF error responses with Retry-After, no-store, and optional overrides', async () => {
    const response = buildCounterIntakeErrorResponse(
      {
        upstreamStatus: 429,
        payload: backendError('TICKET_011', 'Raw TICKET_011 message'),
        retryAfterHeader: '7',
      },
      { status: 400, extra: { meta: { serviceId: 'svc-1' } } }
    );

    expect(response.status).toBe(400);
    expect(response.headers.get('retry-after')).toBe('7');
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'TICKET_011',
      message: COUNTER_INTAKE_ERROR_MESSAGES.TICKET_011,
      meta: { serviceId: 'svc-1' },
    });
  });

  it('includes mapped field errors and defaults to the mapped upstream status', async () => {
    const response = buildCounterIntakeErrorResponse({
      upstreamStatus: 400,
      payload: backendError('SYS_002', 'Validation failed', { customerPhone: 'Sai số' }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_002',
      data: { customerPhone: 'Sai số' },
    });
  });
});
