/** @jest-environment node */

import {
  buildCounterQueueErrorResponse,
  COUNTER_QUEUE_ERROR_MESSAGES,
  mapCounterQueueErrorEnvelope,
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
    { code: 'COUNTER_007', status: 409 },
    { code: 'SYS_002', status: 400 },
    { code: 'SYS_006', status: 400 },
  ];

  it.each(cases)(
    'maps $code into a plain Vietnamese recovery message without leaking the raw code',
    ({ code, status }) => {
      const mapped = mapCounterQueueErrorEnvelope({
        upstreamStatus: status,
        payload: {
          success: false,
          errorCode: code,
          message: 'Chuyên viên backend raw message ' + code,
        },
      });

      expect(mapped.errorCode).toBe(code);
      expect(mapped.message).toBe(COUNTER_QUEUE_ERROR_MESSAGES[code]);
      expect(mapped.message).not.toMatch(INTERNAL_CODE_PATTERN);
      expect(mapped.message.toLowerCase()).not.toContain('chuyên viên');
    }
  );

  it('rewrites SYS_002 field errors and retains them for form binding', () => {
    const mapped = mapCounterQueueErrorEnvelope({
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

    expect(mapped.status).toBe(400);
    expect(mapped.data).toEqual({
      providerId: 'Điểm phục vụ không thuộc ca trực',
      expectedVersion: 'Phải là số nguyên',
    });
    expect(mapped.message).toBe(COUNTER_QUEUE_ERROR_MESSAGES.SYS_002);
  });

  it('rewrites unknown backend messages that mention chuyên viên and strips raw codes', () => {
    const mapped = mapCounterQueueErrorEnvelope({
      upstreamStatus: 409,
      payload: {
        success: false,
        errorCode: 'QUEUE_099',
        message: 'Chuyên viên QUEUE_099 đang được điều phối.',
      },
    });

    expect(mapped.message).toContain('Điểm phục vụ');
    expect(mapped.message.toLowerCase()).not.toContain('chuyên viên');
    expect(mapped.message).not.toMatch(INTERNAL_CODE_PATTERN);
  });

  it('uses the standard mapped fallback for unknown bare errors', () => {
    const mapped = mapCounterQueueErrorEnvelope({
      upstreamStatus: 502,
      payload: null,
    });

    expect(mapped.status).toBe(502);
    expect(mapped.message).not.toMatch(INTERNAL_CODE_PATTERN);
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
