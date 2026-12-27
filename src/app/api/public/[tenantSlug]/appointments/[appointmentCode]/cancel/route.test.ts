/** @jest-environment node */

import { NextResponse } from 'next/server';

import { DEFAULT_CANCEL_REASON_FALLBACK } from '@/features/appointments/appointment-mutation-service';
import {
  getLookupAttestationCookieName,
  LOOKUP_ATTESTATION_HEADER_NAME,
  signLookupAttestation,
} from '@/features/appointments/lookup-attestation';
import {
  resetWidgetRevokedSessionStore,
  revokeWidgetSession,
  signWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
  WIDGET_SESSION_HEADER_NAME,
} from '@/lib/widget/widget-session';
import {
  getBookingContactCookieName,
  resetConsumedBookingContactStore,
  signBookingContactAssertion,
} from '@/lib/auth/booking-contact-assertion';
import {
  CUSTOMER_COOKIE_NAMES,
  signCustomerSessionStore,
  type CustomerSessionStore,
  upsertCustomerTenantSession,
} from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';

import { POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const BACKEND_ORIGIN = 'http://backend.internal:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';
const SECRET = 'v1:11111111111111111111111111111111';
const APPOINTMENT_CODE = 'APT-20261211-0007';

const backendAppointment = {
  id: 'appointment-uuid-1',
  appointmentCode: APPOINTMENT_CODE,
  tenantCode: 'pk-alpha',
  tenantName: 'Phòng khám Alpha',
  serviceId: 'svc-1',
  serviceName: 'Khám tổng quát',
  workDate: '2026-01-12',
  slotStart: '08:15:00',
  slotEnd: '08:45:00',
  customerPhone: '0912345678',
  customerEmail: 'guest@example.vn',
  requestedProviderId: 'staff-lan',
  requestedProviderName: 'BS. Nguyễn Thị Lan',
  qrToken: 'qr-secret-token',
  status: 'CONFIRMED',
  canModify: true,
};

const cancelledAppointment = {
  ...backendAppointment,
  status: 'CANCELLED',
  canModify: false,
  cancellationReason: DEFAULT_CANCEL_REASON_FALLBACK,
};

function cancelRequest(
  body: unknown = {},
  headers: Readonly<Record<string, string>> = {},
  tenantSlug = 'pk-alpha',
  code = APPOINTMENT_CODE
): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/${tenantSlug}/appointments/${code}/cancel`, {
    method: 'POST',
    headers: {
      origin: LOCAL_ORIGIN,
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function routeContext(
  tenantSlug = 'pk-alpha',
  appointmentCode = APPOINTMENT_CODE
): { params: Promise<{ tenantSlug: string; appointmentCode: string }> } {
  return { params: Promise.resolve({ tenantSlug, appointmentCode }) };
}

function setCookieState(state: Record<string, string | undefined>): void {
  mockCookieGet.mockImplementation((name: string) => {
    const value = state[name];
    return value === undefined ? undefined : { name, value };
  });
}

async function sessionCookieValue(
  verifiedEmail = 'guest@example.vn',
  claimedPhone: string | undefined = '0912345678'
): Promise<string> {
  const store: CustomerSessionStore = {
    v: 1,
    sessionsByTenant: {
      'pk-alpha': {
        v: 1,
        userId: 'user-1',
        tenantCode: 'pk-alpha',
        ledgerScope: 'scope-1',
        verifiedEmail,
        ...(claimedPhone ? { claimedPhone } : {}),
        source: 'otp',
        issuedAt: Math.floor(Date.parse('2026-12-01T10:00:00.000Z') / 1000),
        expiresAt: Math.floor(Date.parse('2099-01-15T10:00:00.000Z') / 1000),
      },
    },
  };
  return signCustomerSessionStore(store, parseCustomerSessionSecret(SECRET));
}

async function attestationCookieValue(customerPhone = '0912345678'): Promise<string> {
  return signLookupAttestation({
    tenantCode: 'pk-alpha',
    appointmentCode: APPOINTMENT_CODE,
    customerPhone,
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('POST /api/public/[tenantSlug]/appointments/[appointmentCode]/cancel', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: BACKEND_ORIGIN,
      CUSTOMER_SESSION_SECRET: SECRET,
    };
    mockCookieGet.mockReset();
    setCookieState({});
    resetDefaultRateLimitStore();
    resetConsumedBookingContactStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
    resetDefaultRateLimitStore();
    resetConsumedBookingContactStore();
    jest.restoreAllMocks();
  });

  it('enforces CSRF protection and validates tenant/code/body before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const csrfRes = await POST(
      cancelRequest({}, { origin: 'https://evil.example' }),
      routeContext()
    );
    expect(csrfRes.status).toBe(403);

    const badTenant = await POST(cancelRequest({}, {}, 'BAD SLUG'), routeContext('BAD SLUG'));
    expect(badTenant.status).toBe(400);

    const badCode = await POST(
      cancelRequest({}, {}, 'pk-alpha', 'bad'),
      routeContext('pk-alpha', 'bad')
    );
    expect(badCode.status).toBe(400);

    const badJson = await POST(cancelRequest('{bad'), routeContext());
    expect(badJson.status).toBe(400);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('injects the fallback reason when blank or omitted, resolves appointmentId server-side, and omits sensitive fields', async () => {
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelledAppointment }));

    const res = await POST(cancelRequest({ cancellationReason: '   ' }), routeContext());
    expect(res.status).toBe(200);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/api/v1/public/appointments/lookup?');
    const [cancelUrl, cancelInit] = fetchSpy.mock.calls[1] ?? [];
    expect(cancelUrl).toBe(
      `${BACKEND_ORIGIN}/api/v1/public/appointments/appointment-uuid-1/cancel`
    );
    expect(cancelInit?.method).toBe('POST');
    expect(new Headers(cancelInit?.headers).get('x-tenant-code')).toBe('pk-alpha');
    expect(JSON.parse(String(cancelInit?.body))).toEqual({
      customerPhone: '0912345678',
      cancellationReason: DEFAULT_CANCEL_REASON_FALLBACK,
    });

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.appointment).toMatchObject({
      appointmentCode: APPOINTMENT_CODE,
      status: 'CANCELLED',
      canModify: false,
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('appointment-uuid-1');
    expect(serialized).not.toContain('qr-secret-token');
    expect(serialized).not.toContain('0912345678');
    expect(serialized).not.toContain('guest@example.vn');
    expect(serialized).not.toContain(DEFAULT_CANCEL_REASON_FALLBACK);
  });

  it('forwards non-blank trimmed cancellation reasons as provided', async () => {
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelledAppointment }));

    const res = await POST(
      cancelRequest({ cancellationReason: '  Bận công tác đột xuất  ' }),
      routeContext()
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
      customerPhone: '0912345678',
      cancellationReason: 'Bận công tác đột xuất',
    });
  });

  it('blocks an initiating session from cancelling a delegated Appointment without booking-contact OTP, then consumes nt_booking_contact once verified', async () => {
    const config = parseCustomerSessionSecret(SECRET);
    const initiatingRes = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(initiatingRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-self',
      verifiedEmail: 'initiator@example.vn',
      claimedPhone: '0909999999',
      accessToken: 'eyJ.self.token',
      secretConfig: config,
    });
    const metaCookie = initiatingRes.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`));
    const rawMeta = decodeURIComponent(
      (metaCookie ?? '').slice((metaCookie ?? '').indexOf('=') + 1).split(';')[0] ?? ''
    );
    const attestation = await attestationCookieValue('0912345678');

    // First attempt without nt_booking_contact: initiating session is blocked with delegated_manage 401
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: rawMeta,
      [getLookupAttestationCookieName('pk-alpha')]: attestation,
    });

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { ...backendAppointment, customerEmail: 'recipient@example.vn' },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { ...backendAppointment, customerEmail: 'recipient@example.vn' },
        })
      );

    const blockedRes = await POST(cancelRequest({ customerPhone: '0912345678' }), routeContext());
    expect(blockedRes.status).toBe(401);
    await expect(blockedRes.json()).resolves.toMatchObject({
      success: false,
      requiresVerification: true,
      verificationPurpose: 'delegated_manage',
    });

    // When using attestation without contradictory claimedPhone, delegated appointment requires OTP
    const resNoPhone = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(resNoPhone, {
      tenantCode: 'pk-alpha',
      userId: 'user-self',
      verifiedEmail: 'initiator@example.vn',
      accessToken: 'eyJ.self.token',
      secretConfig: config,
    });
    const metaNoPhoneHeader = resNoPhone.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`));
    const metaNoPhone = decodeURIComponent(
      (metaNoPhoneHeader ?? '').slice((metaNoPhoneHeader ?? '').indexOf('=') + 1).split(';')[0] ??
        ''
    );

    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: metaNoPhone,
      [getLookupAttestationCookieName('pk-alpha')]: attestation,
    });

    const needOtpRes = await POST(cancelRequest({}), routeContext());
    expect(needOtpRes.status).toBe(401);
    await expect(needOtpRes.json()).resolves.toMatchObject({
      success: false,
      requiresVerification: true,
      verificationPurpose: 'delegated_manage',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // Mismatched nt_booking_contact email returns generic 404
    const wrongAssertion = await signBookingContactAssertion(
      {
        tenantCode: 'pk-alpha',
        userId: 'user-wrong',
        verifiedEmail: 'wrong@example.vn',
        secretConfig: config,
      },
      config
    );
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: metaNoPhone,
      [getLookupAttestationCookieName('pk-alpha')]: attestation,
      [getBookingContactCookieName('pk-alpha')]: wrongAssertion,
    });
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { ...backendAppointment, customerEmail: 'recipient@example.vn' },
      })
    );
    const mismatchRes = await POST(cancelRequest({}), routeContext());
    expect(mismatchRes.status).toBe(404);
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    // Matching nt_booking_contact succeeds and consumes the assertion
    const rightAssertion = await signBookingContactAssertion(
      {
        tenantCode: 'pk-alpha',
        userId: 'user-recipient',
        verifiedEmail: 'recipient@example.vn',
        secretConfig: config,
      },
      config
    );
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: metaNoPhone,
      [getLookupAttestationCookieName('pk-alpha')]: attestation,
      [getBookingContactCookieName('pk-alpha')]: rightAssertion,
    });
    fetchSpy
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { ...backendAppointment, customerEmail: 'recipient@example.vn' },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelledAppointment }));

    const okRes = await POST(cancelRequest({}), routeContext());
    expect(okRes.status).toBe(200);
    const setCookies = okRes.headers.getSetCookie();
    expect(
      setCookies.some((c) => c.startsWith(`${getBookingContactCookieName('pk-alpha')}=`))
    ).toBe(true);
    expect(setCookies.some((c) => c.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`))).toBe(
      false
    );

    // Replay of the same assertion is rejected with 401 delegated_manage
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { ...backendAppointment, customerEmail: 'recipient@example.vn' },
      })
    );
    const replayRes = await POST(cancelRequest({}), routeContext());
    expect(replayRes.status).toBe(401);
  });

  it('formats APPT_007 dynamically with Tenant cancellationDeadlineHours and enforces mutation rate limits', async () => {
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse(
          { success: false, errorCode: 'APPT_007', message: 'Deadline passed (APPT_007)' },
          400
        )
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            minLeadTimeHours: 2,
            maxAdvanceBookingDays: 14,
            cancellationDeadlineHours: 4,
          },
        })
      );

    const res = await POST(cancelRequest({}), routeContext());
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.errorCode).toBe('APPT_007');
    expect(body.cancellationDeadlineHours).toBe(4);
    expect(body.message).toContain('4 giờ');
    expect(body.message).not.toContain('APPT_007');

    // Enforce 10 mutations per 5 minutes per phone/code
    for (let i = 0; i < 9; i += 1) {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
        .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelledAppointment }));
      const next = await POST(cancelRequest({}), routeContext());
      expect(next.status).toBe(200);
    }

    const rateLimited = await POST(cancelRequest({}), routeContext());
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.headers.get('Retry-After')).toBeTruthy();
  });

  it('requires verification when phone is absent and maps APPT_001/503/non-JSON upstream errors safely', async () => {
    const missingCreds = await POST(cancelRequest({}), routeContext());
    expect(missingCreds.status).toBe(401);

    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockRejectedValueOnce(new Error('offline'));
    const netErr = await POST(cancelRequest({}), routeContext());
    expect(netErr.status).toBe(503);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(new Response('not-json', { status: 502 }));
    const nonJson = await POST(cancelRequest({}), routeContext());
    expect(nonJson.status).toBe(502);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({ success: false, errorCode: 'APPT_001', message: 'APPT_001' }, 404)
      );
    const appt001 = await POST(cancelRequest({}), routeContext());
    expect(appt001.status).toBe(404);
  });

  it('allows cancel via X-NextTurn-Widget-Session and rejects revoked Widget tokens', async () => {
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(SECRET);
    const { token, session } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-widget-1',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyễn Văn Khách',
        email: '',
        phoneNumber: '0912345678',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelledAppointment }));

    const okRes = await POST(
      cancelRequest({}, { [WIDGET_SESSION_HEADER_NAME]: token }),
      routeContext()
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toMatchObject({
      success: true,
      data: { appointment: { status: 'CANCELLED' } },
    });

    revokeWidgetSession(session.sessionId, session.expiresAt);
    const revokedRes = await POST(
      cancelRequest(
        {},
        {
          [WIDGET_SESSION_HEADER_NAME]: token,
          [LOOKUP_ATTESTATION_HEADER_NAME]: await attestationCookieValue(),
        }
      ),
      routeContext()
    );
    expect(revokedRes.status).toBe(401);
    expect(await revokedRes.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });
    resetWidgetRevokedSessionStore();
  });

  it('allows code+phone and web OTP cancel despite cross-Tenant or expired nt_widget_session cookie', async () => {
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(SECRET);

    const { token: betaWidgetToken } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-beta',
        userId: 'usr-b',
        externalMemberId: 'MEM-B',
        fullName: 'Khach Beta',
        email: 'beta@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );
    const { token: expiredAlphaToken, session: expiredAlphaSession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-a',
        externalMemberId: 'MEM-A',
        fullName: 'Khach Alpha',
        email: 'alpha@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec: 1_000,
      },
      config
    );
    revokeWidgetSession(expiredAlphaSession.sessionId, expiredAlphaSession.expiresAt);

    // 1. Tenant B cookie + code+phone cancel on Tenant A -> 200
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: betaWidgetToken });
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelledAppointment }));
    const crossTenantPhoneCancel = await POST(
      cancelRequest({ customerPhone: '0912345678' }),
      routeContext()
    );
    expect(crossTenantPhoneCancel.status).toBe(200);

    // 2. Expired same-Tenant cookie + explicit code+phone -> 200
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken });
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelledAppointment }));
    const staleCookiePhoneCancel = await POST(
      cancelRequest({ customerPhone: '0912345678' }),
      routeContext()
    );
    expect(staleCookiePhoneCancel.status).toBe(200);

    // 3. Expired same-Tenant cookie + valid web OTP -> 200
    setCookieState({
      [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken,
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: cancelledAppointment }));
    const staleCookieOtpCancel = await POST(cancelRequest({}), routeContext());
    expect(staleCookieOtpCancel.status).toBe(200);

    // 4. Expired same-Tenant cookie with no credentials -> 401 WIDGET_SESSION_EXPIRED
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken });
    const staleCookieNoCredsCancel = await POST(cancelRequest({}), routeContext());
    expect(staleCookieNoCredsCancel.status).toBe(401);
    expect(await staleCookieNoCredsCancel.json()).toMatchObject({
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });
    resetWidgetRevokedSessionStore();
  });
});
