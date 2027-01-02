/** @jest-environment node */

import {
  buildMappedAuthErrorResponse,
  buildMappedBackendErrorResponse,
  mapBackendErrorEnvelope,
  parseBackendSuccessEnvelope,
  parseRetryAfterSeconds,
  readBackendWarning,
} from './envelope';

const INTERNAL_CODE_PATTERN =
  /\b(?:SYS|AUTH|TENANT|STF|SVC|CAL|APPT|TICKET|QUEUE|COUNTER|CHECKIN|FEEDBACK|NOTIF|DASH|ADMIN)_\d{3}\b/;

const BANNED_COPY_PATTERN =
  /\b(?:MVP|Keycloak|Flyway)\b|xóa mềm|hệ thống|tổ chức|backend\.internal/i;

function expectPlainVietnamese(message: string) {
  expect(message).not.toMatch(INTERNAL_CODE_PATTERN);
  expect(message).not.toMatch(BANNED_COPY_PATTERN);
}

describe('mapBackendErrorEnvelope', () => {
  it('keeps 400 SYS_002 field errors for React Hook Form binding', () => {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: 400,
      payload: {
        success: false,
        errorCode: 'SYS_002',
        message: 'Validation failed',
        data: { tenantCode: 'Mã cơ sở phải từ 3 đến 30 ký tự' },
      },
    });

    expect(mapped).toMatchObject({
      status: 400,
      errorCode: 'SYS_002',
      data: { tenantCode: 'Mã cơ sở phải từ 3 đến 30 ký tự' },
    });
    expectPlainVietnamese(mapped.message);
  });

  it.each([
    {
      upstreamStatus: 400,
      errorCode: 'SYS_006',
      expectedStatus: 400,
      expectedText: 'Thông tin lọc hoặc tham số không hợp lệ',
    },
    {
      upstreamStatus: 401,
      errorCode: 'SYS_008',
      expectedStatus: 401,
      expectedText: 'Phiên đăng nhập đã hết hạn',
    },
    {
      upstreamStatus: 403,
      errorCode: 'SYS_009',
      expectedStatus: 403,
      expectedText: 'Bạn không có quyền thực hiện thao tác này',
    },
    {
      upstreamStatus: 409,
      errorCode: 'CAL_014',
      expectedStatus: 409,
      expectedText: 'Dữ liệu đã thay đổi hoặc thao tác không thể thực hiện lúc này',
    },
    {
      upstreamStatus: 500,
      errorCode: 'SYS_005',
      expectedStatus: 500,
      expectedText: 'Không thể hoàn tất thao tác do sự cố nền tảng',
    },
  ])(
    'maps $upstreamStatus $errorCode to a Vietnamese recovery message',
    ({ upstreamStatus, errorCode, expectedStatus, expectedText }) => {
      const mapped = mapBackendErrorEnvelope({
        upstreamStatus,
        payload: { success: false, errorCode, message: 'Raw backend text' },
      });

      expect(mapped.status).toBe(expectedStatus);
      expect(mapped.errorCode).toBe(errorCode);
      expect(mapped.message).toContain(expectedText);
      expectPlainVietnamese(mapped.message);
    }
  );

  it('extracts Retry-After seconds on 429 and includes them in the message', () => {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: 429,
      payload: { success: false, errorCode: 'AUTH_017', message: 'Cooldown active' },
      retryAfterHeader: '30',
    });

    expect(mapped.status).toBe(429);
    expect(mapped.errorCode).toBe('AUTH_017');
    expect(mapped.retryAfterSeconds).toBe(30);
    expect(mapped.message).toContain('30 giây');
    expectPlainVietnamese(mapped.message);
  });

  it('appends Retry-After seconds for catalogued 429 rate-limit codes such as AUTH_015', () => {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: 429,
      payload: { success: false, errorCode: 'AUTH_015', message: 'Too many OTP attempts' },
      retryAfterHeader: '5',
    });

    expect(mapped.status).toBe(429);
    expect(mapped.errorCode).toBe('AUTH_015');
    expect(mapped.retryAfterSeconds).toBe(5);
    expect(mapped.message).toContain('5 giây');
    expectPlainVietnamese(mapped.message);
  });

  it.each([
    {
      upstreamStatus: 409,
      errorCode: 'QUEUE_006',
      expectedStatus: 409,
      expectedText: 'đã có phiếu thứ tự đang hoạt động trong hàng đợi',
    },
    {
      upstreamStatus: 404,
      errorCode: 'TICKET_001',
      expectedStatus: 404,
      expectedText: 'Không tìm thấy phiếu thứ tự trong hàng đợi hiện tại',
    },
    {
      upstreamStatus: 400,
      errorCode: 'TICKET_002',
      expectedStatus: 400,
      expectedText: 'Trạng thái phiếu thứ tự đã thay đổi',
    },
    {
      upstreamStatus: 400,
      errorCode: 'TICKET_010',
      expectedStatus: 400,
      expectedText: 'Dịch vụ hiện không tồn tại hoặc đang tạm ngưng tiếp nhận',
    },
    {
      upstreamStatus: 400,
      errorCode: 'TICKET_014',
      expectedStatus: 400,
      expectedText: 'không diễn ra trong ngày hôm nay',
    },
    {
      upstreamStatus: 409,
      errorCode: 'TICKET_016',
      expectedStatus: 409,
      expectedText: 'xử lý nhiều yêu cầu cùng lúc',
    },
  ])(
    'maps check-in ticket error $errorCode ($upstreamStatus) to specific Vietnamese recovery copy',
    ({ upstreamStatus, errorCode, expectedStatus, expectedText }) => {
      const mapped = mapBackendErrorEnvelope({
        upstreamStatus,
        payload: { success: false, errorCode, message: `Raw backend text for ${errorCode}` },
      });

      expect(mapped.recognized).toBe(true);
      expect(mapped.status).toBe(expectedStatus);
      expect(mapped.errorCode).toBe(errorCode);
      expect(mapped.message).toContain(expectedText);
      expectPlainVietnamese(mapped.message);
    }
  );

  it('maps 429 TICKET_017 with Retry-After: 5 to daily quota copy without a 5-second retry suffix', () => {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: 429,
      payload: {
        success: false,
        errorCode: 'TICKET_017',
        message: 'Cơ sở đã đạt hạn ngạch cấp vé hàng ngày theo gói thuê bao.',
      },
      retryAfterHeader: '5',
    });

    expect(mapped.recognized).toBe(true);
    expect(mapped.status).toBe(429);
    expect(mapped.errorCode).toBe('TICKET_017');
    expect(mapped.message).toContain('hạn ngạch');
    expect(mapped.message).toContain('phiếu thứ tự');
    expect(mapped.message).not.toContain('5 giây');
    expect(mapped.message).not.toContain('quá nhiều yêu cầu');
    expectPlainVietnamese(mapped.message);
  });

  it('maps 409 AUTH_024 nonce replay to a 409 plain Vietnamese message without leaking AUTH_024', () => {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: 409,
      payload: {
        success: false,
        errorCode: 'AUTH_024',
        message: 'Nonce replay detected',
      },
    });

    expect(mapped.recognized).toBe(true);
    expect(mapped.status).toBe(409);
    expect(mapped.errorCode).toBe('AUTH_024');
    expect(mapped.message).toContain('đã được sử dụng');
    expectPlainVietnamese(mapped.message);
  });

  it('maps AUTH_* responses without naming Keycloak or the internal code', () => {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: 503,
      payload: {
        success: false,
        errorCode: 'AUTH_011',
        message: 'Keycloak identity provider service is currently unavailable',
      },
    });

    expect(mapped.status).toBe(503);
    expect(mapped.errorCode).toBe('AUTH_011');
    expectPlainVietnamese(mapped.message);
  });

  it('falls back to a plain Vietnamese message for bodyless or non-envelope upstream errors', () => {
    const mapped = mapBackendErrorEnvelope({
      upstreamStatus: 502,
      payload: '<html>Bad gateway</html>',
    });

    expect(mapped.status).toBe(502);
    expect(mapped.errorCode).toBe('SYS_001');
    expectPlainVietnamese(mapped.message);
  });

  it('never leaks internal codes or Keycloak through any mapped message', () => {
    const payloads = [
      { success: false, errorCode: 'SYS_005', message: 'Database error' },
      { success: false, errorCode: 'AUTH_012', message: 'Keycloak URL failed' },
      { success: false, errorCode: 'SYS_009', message: 'Forbidden at backend.internal' },
      { success: false, errorCode: 'TENANT_010', message: 'Duplicate' },
    ];

    for (const payload of payloads) {
      const mapped = mapBackendErrorEnvelope({ upstreamStatus: 400, payload });
      expectPlainVietnamese(mapped.message);
    }
  });

  it('derives the 401, 403, and 415 fallbacks from the error catalog copy', () => {
    const cases = [
      { status: 401, errorCode: 'SYS_008' },
      { status: 403, errorCode: 'SYS_009' },
      { status: 415, errorCode: 'SYS_011' },
    ];

    for (const { status, errorCode } of cases) {
      const fallback = mapBackendErrorEnvelope({
        upstreamStatus: status,
        payload: { success: false },
      });
      const catalogued = mapBackendErrorEnvelope({
        upstreamStatus: status,
        payload: { success: false, errorCode },
      });

      expect(fallback.recognized).toBe(false);
      expect(fallback.message).toBe(catalogued.message);
    }
  });

  it('maps every documented SYS_*, AUTH_*, and TENANT_001..TENANT_021 code to specific glossary-compliant Vietnamese copy', () => {
    const documentedCodes = [
      'SYS_002',
      'SYS_005',
      'SYS_006',
      'SYS_008',
      'SYS_009',
      'SYS_011',
      ...Array.from({ length: 24 }, (unused, index) => {
        void unused;
        return `AUTH_${String(index + 1).padStart(3, '0')}`;
      }),
      ...Array.from({ length: 21 }, (unused, index) => {
        void unused;
        return `TENANT_${String(index + 1).padStart(3, '0')}`;
      }),
    ];

    const genericFallbacks = new Set(
      [400, 404, 409, 500, 502].map(
        (status) =>
          mapBackendErrorEnvelope({
            upstreamStatus: status,
            payload: { success: false },
          }).message
      )
    );

    for (const errorCode of documentedCodes) {
      const mapped = mapBackendErrorEnvelope({
        upstreamStatus: 500,
        payload: {
          success: false,
          errorCode,
          message: `Raw backend failure for ${errorCode} via Keycloak/Flyway`,
        },
      });

      expect(mapped.recognized).toBe(true);
      expect(mapped.errorCode).toBe(errorCode);
      expect(mapped.message.trim().length).toBeGreaterThan(0);
      expectPlainVietnamese(mapped.message);

      if (errorCode.startsWith('TENANT_')) {
        expect(genericFallbacks.has(mapped.message)).toBe(false);
      }
    }
  });
});

describe('parseRetryAfterSeconds', () => {
  it('parses delta-seconds values', () => {
    expect(parseRetryAfterSeconds('42')).toBe(42);
    expect(parseRetryAfterSeconds('0')).toBe(0);
    expect(parseRetryAfterSeconds(' 15 ')).toBe(15);
  });

  it('parses HTTP-date values relative to now', () => {
    const now = Date.UTC(2026, 11, 5, 7, 0, 0);
    const header = new Date(now + 30_000).toUTCString();
    expect(parseRetryAfterSeconds(header, now)).toBe(30);
  });

  it('returns undefined for missing or invalid values', () => {
    expect(parseRetryAfterSeconds(null)).toBeUndefined();
    expect(parseRetryAfterSeconds(undefined)).toBeUndefined();
    expect(parseRetryAfterSeconds('')).toBeUndefined();
    expect(parseRetryAfterSeconds('-1')).toBeUndefined();
    expect(parseRetryAfterSeconds('soon')).toBeUndefined();
  });
});

describe('optional 200 warning envelopes', () => {
  const warningPayload = {
    success: true,
    data: { id: 'tenant-1', status: 'ACTIVE' },
    warning: {
      code: 'QUOTA_ELEVATION_FAILED',
      message: 'Cơ sở đã được phê duyệt nhưng chưa áp dụng được hạn ngạch chuẩn.',
      retryable: true,
    },
  };

  it('reads an optional warning without failing the success payload', () => {
    expect(readBackendWarning(warningPayload)).toEqual({
      code: 'QUOTA_ELEVATION_FAILED',
      message: 'Cơ sở đã được phê duyệt nhưng chưa áp dụng được hạn ngạch chuẩn.',
      retryable: true,
    });
    expect(parseBackendSuccessEnvelope(warningPayload)).toEqual({
      data: { id: 'tenant-1', status: 'ACTIVE' },
      warning: {
        code: 'QUOTA_ELEVATION_FAILED',
        message: 'Cơ sở đã được phê duyệt nhưng chưa áp dụng được hạn ngạch chuẩn.',
        retryable: true,
      },
    });
  });

  it('tolerates a success envelope without a warning', () => {
    const payload = { success: true, data: { id: 'tenant-1' } };
    expect(readBackendWarning(payload)).toBeNull();
    expect(parseBackendSuccessEnvelope(payload)).toEqual({
      data: { id: 'tenant-1' },
      warning: null,
    });
  });

  it('ignores malformed warnings and non-success payloads', () => {
    expect(readBackendWarning({ success: true, data: {}, warning: { code: 'X' } })).toBeNull();
    expect(parseBackendSuccessEnvelope({ success: false, data: {} })).toBeNull();
  });
});

describe('buildMappedBackendErrorResponse', () => {
  it('sets the Retry-After header when the upstream response supplied one', async () => {
    const response = buildMappedBackendErrorResponse({
      upstreamStatus: 429,
      payload: { success: false, errorCode: 'AUTH_017', message: 'Cooldown' },
      retryAfterHeader: '25',
    });

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('25');
    const body = await response.json();
    expect(body.retryAfterSeconds).toBe(25);
    expect(body.message).toContain('25 giây');
    expectPlainVietnamese(body.message);
  });

  it('supports route-specific message and field overrides', async () => {
    const response = buildMappedBackendErrorResponse(
      {
        upstreamStatus: 400,
        payload: { success: false, errorCode: 'SYS_002', message: 'Bad input', data: {} },
      },
      {
        message: 'Mã cơ sở không hợp lệ.',
        data: { tenantCode: 'Mã cơ sở không đúng định dạng.' },
      }
    );

    const body = await response.json();
    expect(response.status).toBe(400);
    expect(body.message).toBe('Mã cơ sở không hợp lệ.');
    expect(body.data).toEqual({ tenantCode: 'Mã cơ sở không đúng định dạng.' });
  });
});

describe('buildMappedAuthErrorResponse', () => {
  it('builds the mapped envelope for a recognized backend auth error', async () => {
    const response = buildMappedAuthErrorResponse(401, {
      success: false,
      errorCode: 'AUTH_005',
      message: 'Invalid authorization code',
    });

    expect(response.status).toBe(401);
    const body = await response.json();
    expect(body).toMatchObject({ success: false, errorCode: 'AUTH_005' });
    expectPlainVietnamese(body.message);
  });

  it('falls back to the generic login failure for an unrecognized envelope', async () => {
    const response = buildMappedAuthErrorResponse(502, '<html>Bad gateway</html>');

    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body).toEqual({
      success: false,
      errorCode: 'SYS_001',
      message: 'Không thể hoàn tất đăng nhập. Vui lòng thử lại.',
    });
  });
});
