import {
  clearWidgetClosureToken,
  setWidgetClosureToken,
} from '@/features/widget/widget-session-closure';
import { subscribeWidgetSessionExpired } from '@/features/widget/widget-bff-client';

import {
  CustomerAuthApiError,
  inspectCustomerSession,
  logoutCustomerSession,
  sendCustomerOtp,
  verifyCustomerOtp,
} from './customer-otp-client';
import { CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE } from './customer-otp.schema';

describe('customer-otp-client', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('posts email OTP send requests and returns timing metadata', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            email: 'guest@example.vn',
            expiresInSeconds: 300,
            resendCooldownSeconds: 60,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const result = await sendCustomerOtp({
      tenantCode: 'pk-alpha',
      email: 'guest@example.vn',
    });

    expect(result).toEqual({
      email: 'guest@example.vn',
      expiresInSeconds: 300,
      resendCooldownSeconds: 60,
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/customer/otp/send',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({ tenantCode: 'pk-alpha', email: 'guest@example.vn' }),
      })
    );
  });

  it('throws CustomerAuthApiError with Retry-After and fieldErrors on send failure', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Vui lòng chờ 45 giây trước khi yêu cầu mã xác thực mới.',
        }),
        {
          status: 429,
          headers: { 'content-type': 'application/json', 'Retry-After': '45' },
        }
      )
    );

    await expect(
      sendCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn' })
    ).rejects.toMatchObject({
      name: 'CustomerAuthApiError',
      status: 429,
      errorCode: 'AUTH_017',
      retryAfterSeconds: 45,
      message: 'Vui lòng chờ 45 giây trước khi yêu cầu mã xác thực mới.',
    });

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SYS_002',
          message: 'Email không đúng định dạng.',
          data: { email: 'Email không đúng định dạng.' },
        }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      )
    );

    await expect(sendCustomerOtp({ tenantCode: 'pk-alpha', email: 'bad' })).rejects.toMatchObject({
      status: 400,
      errorCode: 'SYS_002',
      fieldErrors: { email: 'Email không đúng định dạng.' },
    });
  });

  it('verifies OTP and returns validated public Customer session', async () => {
    const session = {
      tenantCode: 'pk-alpha',
      ledgerScope: 'scope-abc',
      verifiedEmail: 'guest@example.vn',
      source: 'otp' as const,
      issuedAt: '2026-12-11T10:00:00.000Z',
      expiresAt: '2027-01-15T10:00:00.000Z',
    };

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            status: 'authenticated',
            session,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const verified = await verifyCustomerOtp({
      tenantCode: 'pk-alpha',
      email: 'guest@example.vn',
      otp: '123456',
    });

    expect(verified).toEqual(session);
  });

  it('propagates remainingAttempts on AUTH_013 and fail-closed 503 on network failure', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_013',
          message: 'Mã xác minh chưa đúng. Còn 2 lần thử.',
          remainingAttempts: 2,
        }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      )
    );

    await expect(
      verifyCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn', otp: '000000' })
    ).rejects.toMatchObject({
      status: 400,
      errorCode: 'AUTH_013',
      remainingAttempts: 2,
    });

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Offline'));
    let caught: unknown;
    try {
      await verifyCustomerOtp({
        tenantCode: 'pk-alpha',
        email: 'guest@example.vn',
        otp: '123456',
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(CustomerAuthApiError);
    expect(caught).toMatchObject({
      status: 503,
      message: CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE,
    });
  });

  it('inspects Tenant session state and logs out cleanly', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            status: 'unauthenticated',
            tenantCode: 'pk-alpha',
            session: null,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const inspected = await inspectCustomerSession('pk-alpha');
    expect(inspected).toEqual({
      status: 'unauthenticated',
      tenantCode: 'pk-alpha',
      session: null,
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/customer/session?tenantCode=pk-alpha',
      expect.objectContaining({ method: 'GET', credentials: 'same-origin', cache: 'no-store' })
    );

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            loggedOut: true,
            scope: 'tenant',
            tenantCode: 'pk-alpha',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const logoutResult = await logoutCustomerSession({ tenantCode: 'pk-alpha' });
    expect(logoutResult).toEqual({
      loggedOut: true,
      scope: 'tenant',
      tenantCode: 'pk-alpha',
    });
  });

  it('attaches X-NextTurn-Widget-Session on inspectCustomerSession and notifies re-handshake on 401 WIDGET_SESSION_EXPIRED', async () => {
    setWidgetClosureToken('pk-alpha', 'v1.widget.closure');
    const expiredListener = jest.fn();
    const unsubscribe = subscribeWidgetSessionExpired('pk-alpha', expiredListener);

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              status: 'authenticated',
              tenantCode: 'pk-alpha',
              session: {
                tenantCode: 'pk-alpha',
                ledgerScope: 'scope-widget',
                verifiedEmail: '',
                claimedPhone: '0901234567',
                source: 'widget',
                issuedAt: '2026-12-13T10:00:00.000Z',
                expiresAt: '2026-12-13T10:30:00.000Z',
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'WIDGET_SESSION_EXPIRED',
            message: 'Phiên tiện ích đặt lịch đã hết hạn.',
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        )
      );

    const result = await inspectCustomerSession('pk-alpha');
    expect(result.status).toBe('authenticated');
    expect(new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get('X-NextTurn-Widget-Session')).toBe(
      'v1.widget.closure'
    );

    await expect(inspectCustomerSession('pk-alpha')).rejects.toMatchObject({
      status: 401,
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });
    expect(expiredListener).toHaveBeenCalledWith('session_expired');

    unsubscribe();
    clearWidgetClosureToken('pk-alpha');
  });

  it('handles network errors, non-JSON payloads, invalid envelopes, and non-numeric Retry-After cleanly', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Offline'));
    await expect(
      sendCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn' })
    ).rejects.toMatchObject({ status: 503 });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>502</html>', { status: 502 }));
    await expect(
      sendCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn' })
    ).rejects.toMatchObject({ status: 502 });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { wrong: true } }), { status: 200 })
      );
    await expect(
      sendCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn' })
    ).rejects.toMatchObject({ status: 502 });

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response('not-an-envelope', {
        status: 429,
        headers: { 'Retry-After': 'Wed, 21 Oct 2015 07:28:00 GMT' },
      })
    );
    await expect(
      sendCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn' })
    ).rejects.toMatchObject({ status: 429, retryAfterSeconds: undefined });

    const futureDateHeader = new Date(Date.now() + 90_000).toUTCString();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Vui lòng chờ một chút trước khi yêu cầu mã xác thực mới.',
        }),
        {
          status: 429,
          headers: { 'content-type': 'application/json', 'Retry-After': futureDateHeader },
        }
      )
    );
    try {
      await sendCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn' });
      throw new Error('Expected 429 rejection');
    } catch (error) {
      expect(error).toBeInstanceOf(CustomerAuthApiError);
      const apiError = error as CustomerAuthApiError;
      expect(apiError.status).toBe(429);
      expect(apiError.retryAfterSeconds).toBeGreaterThanOrEqual(88);
      expect(apiError.retryAfterSeconds).toBeLessThanOrEqual(92);
    }

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SYS_001',
          message: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau 240 giây.',
          retryAfterSeconds: 60,
        }),
        {
          status: 429,
          headers: { 'content-type': 'application/json', 'Retry-After': '120' },
        }
      )
    );
    await expect(
      sendCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn' })
    ).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 240,
    });

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_017',
          message: 'Vui lòng chờ 48 giây trước khi yêu cầu mã xác thực mới.',
        }),
        {
          status: 429,
          headers: {
            'content-type': 'application/json',
            'Retry-After': 'Wed, 21 Oct 2015 07:28:00 GMT',
          },
        }
      )
    );
    await expect(
      sendCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn' })
    ).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 48,
    });

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { status: 'authenticated' } }), {
        status: 200,
      })
    );
    await expect(
      verifyCustomerOtp({ tenantCode: 'pk-alpha', email: 'guest@example.vn', otp: '123456' })
    ).rejects.toMatchObject({ status: 503, message: CUSTOMER_AUTH_FAIL_CLOSED_MESSAGE });

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Offline'));
    await expect(inspectCustomerSession('pk-alpha')).rejects.toMatchObject({ status: 503 });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, message: 'Bad tenant' }), { status: 400 })
      );
    await expect(inspectCustomerSession('pk-alpha')).rejects.toMatchObject({
      status: 400,
      message: 'Bad tenant',
    });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { status: 'bogus' } }), { status: 200 })
      );
    await expect(inspectCustomerSession('pk-alpha')).rejects.toMatchObject({ status: 502 });

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Offline'));
    await expect(logoutCustomerSession()).rejects.toMatchObject({ status: 503 });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 403 }));
    await expect(logoutCustomerSession()).rejects.toMatchObject({ status: 403 });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: {} }), { status: 200 })
      );
    await expect(logoutCustomerSession()).rejects.toMatchObject({ status: 502 });
  });

  it('forwards X-NextTurn-Widget-Origin, probes GET /api/widget/[tenantSlug]/session?originDomain=..., retains ephemeralToken on 401, and clears it on 200', async () => {
    const closureModule = await import('@/features/widget/widget-session-closure');
    closureModule.clearWidgetClosureToken('pk-alpha');

    const session = {
      tenantCode: 'pk-alpha',
      ledgerScope: 'scope-otp',
      verifiedEmail: 'fallback@example.vn',
      source: 'otp' as const,
      issuedAt: '2026-12-11T10:00:00.000Z',
      expiresAt: '2027-01-15T10:00:00.000Z',
    };

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              status: 'authenticated',
              session,
              ephemeralToken: 'widget-otp-closure-token',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'WIDGET_SESSION_EXPIRED',
            message: 'Cookie blocked',
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              status: 'authenticated',
              session,
              ephemeralToken: 'widget-otp-closure-token-cookie-ok',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              active: true,
              cookieActive: true,
              transport: 'cookie',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    // 1. Cookie-blocked probe (401) -> retains ephemeralToken strictly in closure
    const verifiedMemory = await verifyCustomerOtp(
      { tenantCode: 'pk-alpha', email: 'fallback@example.vn', otp: '123456' },
      { widgetHostOrigin: 'https://portal.business.vn' }
    );

    expect(verifiedMemory).toEqual(session);
    const [, verifyInit] = fetchSpy.mock.calls[0];
    expect((verifyInit?.headers as Record<string, string>)['X-NextTurn-Widget-Origin']).toBe(
      'https://portal.business.vn'
    );
    const [probeUrl1, probeInit1] = fetchSpy.mock.calls[1];
    expect(probeUrl1).toBe(
      '/api/widget/pk-alpha/session?originDomain=https%3A%2F%2Fportal.business.vn'
    );
    expect(probeInit1?.credentials).toBe('include');
    expect(new Headers(probeInit1?.headers).get('X-NextTurn-Widget-Session')).toBeNull();
    expect(closureModule.getWidgetClosureToken('pk-alpha')).toBe('widget-otp-closure-token');

    // 2. Cookie-working probe (200) -> clears ephemeralToken immediately
    const verifiedCookie = await verifyCustomerOtp(
      { tenantCode: 'pk-alpha', email: 'fallback@example.vn', otp: '123456' },
      { widgetHostOrigin: 'https://portal.business.vn' }
    );
    expect(verifiedCookie).toEqual(session);
    const [probeUrl2, probeInit2] = fetchSpy.mock.calls[3];
    expect(probeUrl2).toBe(
      '/api/widget/pk-alpha/session?originDomain=https%3A%2F%2Fportal.business.vn'
    );
    expect(probeInit2?.credentials).toBe('include');
    expect(new Headers(probeInit2?.headers).get('X-NextTurn-Widget-Session')).toBeNull();
    expect(closureModule.getWidgetClosureToken('pk-alpha')).toBeNull();
  });
});
