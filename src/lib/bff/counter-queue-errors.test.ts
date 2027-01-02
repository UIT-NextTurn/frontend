/** @jest-environment node */

import {
  buildCounterQueueErrorResponse,
  COUNTER_QUEUE_ERROR_MESSAGES,
} from './counter-queue-errors';
import { rewriteFieldErrorsServicePointCopy, rewriteServicePointCopy } from './counter-error-copy';

const INTERNAL_CODE_PATTERN =
  /\b(?:SYS|AUTH|TENANT|STF|SVC|CAL|APPT|TICKET|QUEUE|COUNTER|CHECKIN|FEEDBACK|NOTIF|DASH|ADMIN)_\d{3}\b/;

describe('counter error copy', () => {
  it('rewrites backend chuyên viên references case-insensitively to Điểm phục vụ', () => {
    expect(rewriteServicePointCopy('Chuyên viên đang bận')).toBe('Điểm phục vụ đang bận');
    expect(rewriteServicePointCopy('Hiện toàn bộ CHUYÊN VIÊN phụ trách đang bận.')).toBe(
      'Hiện toàn bộ Điểm phục vụ phụ trách đang bận.'
    );
    expect(rewriteServicePointCopy('Không có chuyên  viên khả dụng')).toBe(
      'Không có Điểm phục vụ khả dụng'
    );
    expect(rewriteServicePointCopy('Không có gì thay đổi')).toBe('Không có gì thay đổi');
  });

  it('rewrites field error maps while preserving absent maps', () => {
    expect(rewriteFieldErrorsServicePointCopy(undefined)).toBeUndefined();
    expect(
      rewriteFieldErrorsServicePointCopy({
        providerId: 'Chuyên viên không hợp lệ',
        counterLabel: 'Tối đa 50 ký tự',
      })
    ).toEqual({
      providerId: 'Điểm phục vụ không hợp lệ',
      counterLabel: 'Tối đa 50 ký tự',
    });
  });
});

describe('counter queue error mapping', () => {
  const cases: Array<{ code: keyof typeof COUNTER_QUEUE_ERROR_MESSAGES; status: number }> = [
    { code: 'QUEUE_008', status: 404 },
    { code: 'QUEUE_009', status: 409 },
    { code: 'QUEUE_010', status: 409 },
    { code: 'QUEUE_011', status: 400 },
    { code: 'QUEUE_012', status: 409 },
    { code: 'QUEUE_013', status: 409 },
    { code: 'QUEUE_014', status: 409 },
    { code: 'COUNTER_007', status: 409 },
    { code: 'SYS_002', status: 400 },
    { code: 'SYS_006', status: 400 },
  ];

  it.each(cases)(
    'maps $code into a plain Vietnamese recovery message without leaking the raw code',
    async ({ code, status }) => {
      const response = buildCounterQueueErrorResponse({
        upstreamStatus: status,
        payload: {
          success: false,
          errorCode: code,
          message: 'Chuyên viên backend raw message ' + code,
        },
      });
      const body = (await response.json()) as { errorCode: string; message: string };

      expect(response.status).toBe(status);
      expect(body.errorCode).toBe(code);
      expect(body.message).toBe(COUNTER_QUEUE_ERROR_MESSAGES[code]);
      expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');
    }
  );

  it('maps backend reservation-conflict codes to localized copy mentioning reservation without raw codes', async () => {
    for (const code of ['QUEUE_010', 'QUEUE_013', 'QUEUE_014'] as const) {
      const response = buildCounterQueueErrorResponse({
        upstreamStatus: 409,
        payload: {
          success: false,
          errorCode: code,
          message: 'Chuyên viên được chọn hiện không khả dụng hoặc đang phục vụ khách khác.',
        },
      });
      const body = (await response.json()) as { errorCode: string; message: string };

      expect(response.status).toBe(409);
      expect(body.errorCode).toBe(code);
      expect(body.message).toBe(COUNTER_QUEUE_ERROR_MESSAGES[code]);
      expect(body.message).toContain('Điểm phục vụ');
      expect(body.message).toContain('lịch hẹn');
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');
      expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
    }
  });

  it.each([
    {
      code: 'TICKET_001',
      status: 404,
      expectedFragment: 'Không tìm thấy phiếu thứ tự trong hàng đợi hiện tại',
    },
    {
      code: 'TICKET_002',
      status: 400,
      expectedFragment: 'Trạng thái phiếu thứ tự đã thay đổi',
    },
    {
      code: 'QUEUE_006',
      status: 409,
      expectedFragment: 'đã có phiếu thứ tự đang hoạt động trong hàng đợi',
    },
  ])(
    'maps shared catalog code $code ($status) into plain Vietnamese recovery copy without leaking the raw code',
    async ({ code, status, expectedFragment }) => {
      const response = buildCounterQueueErrorResponse({
        upstreamStatus: status,
        payload: {
          success: false,
          errorCode: code,
          message: 'Raw backend message ' + code,
        },
      });
      const body = (await response.json()) as { errorCode: string; message: string };

      expect(response.status).toBe(status);
      expect(body.errorCode).toBe(code);
      expect(body.message).toContain(expectedFragment);
      expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
      expect(body.message.toLowerCase()).not.toContain('chuyên viên');
    }
  );

  it('rewrites SYS_002 field errors and retains them for form binding', async () => {
    const response = buildCounterQueueErrorResponse({
      upstreamStatus: 400,
      payload: {
        success: false,
        errorCode: 'SYS_002',
        message: 'Validation failed',
        data: {
          providerId: 'Chuyên viên không thuộc ca trực',
          expectedVersion: 'Phải là số nguyên',
        },
      },
    });
    const body = (await response.json()) as {
      message: string;
      data?: Record<string, string>;
    };

    expect(response.status).toBe(400);
    expect(body.data).toEqual({
      providerId: 'Điểm phục vụ không thuộc ca trực',
      expectedVersion: 'Phải là số nguyên',
    });
    expect(body.message).toBe(COUNTER_QUEUE_ERROR_MESSAGES.SYS_002);
  });

  it('rewrites unknown backend messages that mention chuyên viên and strips raw codes', async () => {
    const response = buildCounterQueueErrorResponse({
      upstreamStatus: 409,
      payload: {
        success: false,
        errorCode: 'QUEUE_099',
        message: 'Chuyên viên QUEUE_099 đang được điều phối.',
      },
    });
    const body = (await response.json()) as { message: string };

    expect(response.status).toBe(409);
    expect(body.message).toContain('Điểm phục vụ');
    expect(body.message.toLowerCase()).not.toContain('chuyên viên');
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });

  it('uses the standard mapped fallback for unknown bare errors', async () => {
    const response = buildCounterQueueErrorResponse({
      upstreamStatus: 502,
      payload: null,
    });
    const body = (await response.json()) as { message: string };

    expect(response.status).toBe(502);
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });

  it('builds JSON error responses with rewritten field data and Retry-After', async () => {
    const response = buildCounterQueueErrorResponse({
      upstreamStatus: 429,
      payload: {
        success: false,
        errorCode: 'RATE_LIMITED',
        message: 'Too many requests',
      },
      retryAfterHeader: '15',
    });

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('15');
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'RATE_LIMITED',
    });

    const sysResponse = buildCounterQueueErrorResponse({
      upstreamStatus: 400,
      payload: {
        success: false,
        errorCode: 'SYS_002',
        message: 'Validation failed',
        data: { serviceId: 'Chuyên viên bắt buộc' },
      },
    });
    await expect(sysResponse.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_002',
      data: { serviceId: 'Điểm phục vụ bắt buộc' },
    });
  });
});
