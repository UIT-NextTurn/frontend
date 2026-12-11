/** @jest-environment node */

import {
  buildAppointmentLookupFailureResponse,
  buildVerificationRequiredResponse,
  collectFieldErrors,
  readServerLookupCredentials,
} from './appointment-bff';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

describe('appointment BFF helpers', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    mockCookieGet.mockReset();
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
  });

  it('maps every lookup failure kind to a Customer-safe response', async () => {
    const notFound = buildAppointmentLookupFailureResponse({ ok: false, kind: 'not_found' });
    expect(notFound.status).toBe(404);
    expect((await notFound.json()) as { message: string }).toMatchObject({
      message:
        'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.',
    });

    const unavailable = buildAppointmentLookupFailureResponse({ ok: false, kind: 'unavailable' });
    expect(unavailable.status).toBe(503);

    const invalid = buildAppointmentLookupFailureResponse({
      ok: false,
      kind: 'invalid_response',
    });
    expect(invalid.status).toBe(502);

    const upstream = buildAppointmentLookupFailureResponse({
      ok: false,
      kind: 'upstream',
      upstreamStatus: 429,
      payload: { success: false, errorCode: 'SYS_001' },
      retryAfterHeader: '9',
    });
    expect(upstream.status).toBe(429);
    expect(upstream.headers.get('retry-after')).toBe('9');
    expect(((await upstream.json()) as { message: string }).message).toContain('9 giây');
  });

  it('marks verification-required responses without depending on Appointment existence', async () => {
    const response = buildVerificationRequiredResponse({ message: 'Vui lòng xác minh.' });
    expect(response.status).toBe(401);
    expect((await response.json()) as Record<string, unknown>).toMatchObject({
      success: false,
      message: 'Vui lòng xác minh.',
      requiresVerification: true,
    });
  });

  it('collects the first message per field with a fallback for empty issues', () => {
    expect(collectFieldErrors([], 'appointmentCode')).toEqual({
      appointmentCode: 'Thông tin tra cứu không hợp lệ.',
    });

    expect(
      collectFieldErrors(
        [
          { path: ['customerPhone'], message: 'first' },
          { path: ['customerPhone'], message: 'second' },
          { path: [], message: 'root' },
        ],
        'appointmentCode'
      )
    ).toEqual({ customerPhone: 'first', appointmentCode: 'root' });
  });

  it('degrades to no credentials when cookies are present but the signing secret is missing', async () => {
    delete process.env.CUSTOMER_SESSION_SECRET;
    mockCookieGet.mockImplementation((name: string) => ({
      name,
      value: 'v1.payload.signature',
    }));

    await expect(readServerLookupCredentials('pk-alpha', 'APT-20261211-0007')).resolves.toEqual({
      session: null,
      attestation: null,
    });
  });
});
