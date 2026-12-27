/** @jest-environment node */

import { NextResponse } from 'next/server';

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

import { PUT } from './route';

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

function rescheduleRequest(
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
  tenantSlug = 'pk-alpha',
  code = APPOINTMENT_CODE
): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/${tenantSlug}/appointments/${code}/reschedule`, {
    method: 'PUT',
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

async function sessionCookieValue(verifiedEmail = 'guest@example.vn'): Promise<string> {
  const store: CustomerSessionStore = {
    v: 1,
    sessionsByTenant: {
      'pk-alpha': {
        v: 1,
        userId: 'user-1',
        tenantCode: 'pk-alpha',
        ledgerScope: 'scope-1',
        verifiedEmail,
        claimedPhone: '0912345678',
        source: 'otp',
        issuedAt: Math.floor(Date.parse('2026-12-01T10:00:00.000Z') / 1000),
        expiresAt: Math.floor(Date.parse('2099-01-15T10:00:00.000Z') / 1000),
      },
    },
  };
  return signCustomerSessionStore(store, parseCustomerSessionSecret(SECRET));
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('PUT /api/public/[tenantSlug]/appointments/[appointmentCode]/reschedule', () => {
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

  it('rejects CSRF violations, missing newSlotId, and contradictory Service Point flags', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const csrfRes = await PUT(
      rescheduleRequest({ newSlotId: 'slot-2' }, { origin: 'https://evil.example' }),
      routeContext()
    );
    expect(csrfRes.status).toBe(403);

    const missingSlot = await PUT(rescheduleRequest({}), routeContext());
    expect(missingSlot.status).toBe(400);

    const contradictory = await PUT(
      rescheduleRequest({
        newSlotId: 'slot-2',
        clearRequestedProvider: true,
        requestedProviderId: 'staff-minh',
      }),
      routeContext()
    );
    expect(contradictory.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('preserves existing requestedProviderId by default and drops sensitive fields', async () => {
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            ...backendAppointment,
            slotId: 'slot-2',
            workDate: '2026-01-13',
            slotStart: '09:00:00',
            slotEnd: '09:30:00',
          },
        })
      );

    const res = await PUT(rescheduleRequest({ newSlotId: 'slot-2' }), routeContext());
    expect(res.status).toBe(200);

    const [url, init] = fetchSpy.mock.calls[1] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/appointments/appointment-uuid-1/reschedule`);
    expect(init?.method).toBe('PUT');
    const upstreamPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(upstreamPayload).toEqual({
      customerPhone: '0912345678',
      newSlotId: 'slot-2',
    });
    expect('requestedProviderId' in upstreamPayload).toBe(false);
    expect('clearRequestedProvider' in upstreamPayload).toBe(false);

    const body = await res.json();
    expect(body.data.appointment).toMatchObject({
      workDate: '2026-01-13',
      slotStart: '09:00',
      slotEnd: '09:30',
      requestedProviderId: 'staff-lan',
      requestedProviderName: 'BS. Nguyễn Thị Lan',
    });
    expect(JSON.stringify(body)).not.toContain('appointment-uuid-1');
  });

  it('supports explicit replacement and explicit pooled clearing contracts', async () => {
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            ...backendAppointment,
            slotId: 'slot-2',
            requestedProviderId: 'staff-minh',
            requestedProviderName: 'BS. Trần Minh',
          },
        })
      );

    const replaceRes = await PUT(
      rescheduleRequest({ newSlotId: 'slot-2', requestedProviderId: 'staff-minh' }),
      routeContext()
    );
    expect(replaceRes.status).toBe(200);
    expect(JSON.parse(String(fetchSpy.mock.calls[1]?.[1]?.body))).toEqual({
      customerPhone: '0912345678',
      newSlotId: 'slot-2',
      requestedProviderId: 'staff-minh',
    });

    fetchSpy
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            ...backendAppointment,
            slotId: 'slot-3',
            requestedProviderId: null,
            requestedProviderName: null,
          },
        })
      );

    const clearRes = await PUT(
      rescheduleRequest({ newSlotId: 'slot-3', clearRequestedProvider: true }),
      routeContext()
    );
    expect(clearRes.status).toBe(200);
    expect(JSON.parse(String(fetchSpy.mock.calls[3]?.[1]?.body))).toEqual({
      customerPhone: '0912345678',
      newSlotId: 'slot-3',
      clearRequestedProvider: true,
      requestedProviderId: null,
    });
    const clearBody = await clearRes.json();
    expect(clearBody.data.appointment.requestedProviderId).toBeUndefined();
  });

  it('maps 409 APPT_002, CAL_014, APPT_017, and dynamic APPT_007 without exposing raw codes', async () => {
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({ success: false, errorCode: 'APPT_017', message: 'APPT_017 raw' }, 400)
      );

    const appt017Res = await PUT(rescheduleRequest({ newSlotId: 'slot-2' }), routeContext());
    expect(appt017Res.status).toBe(400);
    const appt017Body = await appt017Res.json();
    expect(appt017Body.errorCode).toBe('APPT_017');
    expect(appt017Body.message).toContain('Để cơ sở sắp xếp');
    expect(appt017Body.message).not.toContain('APPT_017');

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({ success: false, errorCode: 'CAL_014', message: 'CAL_014 raw' }, 409)
      );

    const conflictRes = await PUT(rescheduleRequest({ newSlotId: 'slot-2' }), routeContext());
    expect(conflictRes.status).toBe(409);
    const conflictBody = await conflictRes.json();
    expect(conflictBody.errorCode).toBe('CAL_014');
    expect(conflictBody.message).not.toContain('CAL_014');

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({ success: false, errorCode: 'APPT_007', message: 'APPT_007 raw' }, 400)
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            minLeadTimeHours: 1,
            maxAdvanceBookingDays: 14,
            cancellationDeadlineHours: 6,
          },
        })
      );

    const deadlineRes = await PUT(rescheduleRequest({ newSlotId: 'slot-2' }), routeContext());
    expect(deadlineRes.status).toBe(400);
    const deadlineBody = await deadlineRes.json();
    expect(deadlineBody.errorCode).toBe('APPT_007');
    expect(deadlineBody.cancellationDeadlineHours).toBe(6);
    expect(deadlineBody.message).toContain('6 giờ');
    expect(deadlineBody.message).not.toContain('APPT_007');
  });

  it('requires delegated_manage OTP when active session differs from Appointment email and preserves assertion across 409/APPT_017 until 200', async () => {
    const config = parseCustomerSessionSecret(SECRET);
    const resNoPhone = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(resNoPhone, {
      tenantCode: 'pk-alpha',
      userId: 'user-self',
      verifiedEmail: 'initiator@example.vn',
      accessToken: 'eyJ.self.token',
      secretConfig: config,
    });
    const metaHeader = resNoPhone.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`));
    const rawMeta = decodeURIComponent(
      (metaHeader ?? '').slice((metaHeader ?? '').indexOf('=') + 1).split(';')[0] ?? ''
    );
    const attestation = await signLookupAttestation({
      tenantCode: 'pk-alpha',
      appointmentCode: APPOINTMENT_CODE,
      customerPhone: '0912345678',
    });

    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: rawMeta,
      [getLookupAttestationCookieName('pk-alpha')]: attestation,
    });

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { ...backendAppointment, customerEmail: 'recipient@example.vn' },
      })
    );

    const needOtp = await PUT(rescheduleRequest({ newSlotId: 'slot-2' }), routeContext());
    expect(needOtp.status).toBe(401);
    await expect(needOtp.json()).resolves.toMatchObject({
      requiresVerification: true,
      verificationPurpose: 'delegated_manage',
    });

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
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: rawMeta,
      [getLookupAttestationCookieName('pk-alpha')]: attestation,
      [getBookingContactCookieName('pk-alpha')]: rightAssertion,
    });

    // If backend returns APPT_017, assertion stays valid for the explicit retry
    fetchSpy
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { ...backendAppointment, customerEmail: 'recipient@example.vn' },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: false, errorCode: 'APPT_017', message: 'APPT_017' }, 400)
      );
    const appt017Res = await PUT(rescheduleRequest({ newSlotId: 'slot-2' }), routeContext());
    expect(appt017Res.status).toBe(400);

    // Explicit pooled retry succeeds and consumes nt_booking_contact
    fetchSpy
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { ...backendAppointment, customerEmail: 'recipient@example.vn' },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: {
            ...backendAppointment,
            customerEmail: 'recipient@example.vn',
            slotId: 'slot-2',
            requestedProviderId: null,
            requestedProviderName: null,
          },
        })
      );
    const retryOk = await PUT(
      rescheduleRequest({ newSlotId: 'slot-2', clearRequestedProvider: true }),
      routeContext()
    );
    expect(retryOk.status).toBe(200);
    expect(
      retryOk.headers
        .getSetCookie()
        .some((c) => c.startsWith(`${getBookingContactCookieName('pk-alpha')}=`))
    ).toBe(true);

    // Replay rejected
    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { ...backendAppointment, customerEmail: 'recipient@example.vn' },
      })
    );
    const replay = await PUT(rescheduleRequest({ newSlotId: 'slot-2' }), routeContext());
    expect(replay.status).toBe(401);
  });

  it('allows reschedule via X-NextTurn-Widget-Session and rejects revoked Widget tokens', async () => {
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(SECRET);
    const { token, session } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-widget-1',
        externalMemberId: 'MEM-1',
        fullName: 'Nguyễn Văn Khách',
        email: 'guest@example.vn',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { ...backendAppointment, slotId: 'slot-2' },
        })
      );

    const okRes = await PUT(
      rescheduleRequest(
        { newSlotId: 'slot-2' },
        {
          [WIDGET_SESSION_HEADER_NAME]: token,
          [LOOKUP_ATTESTATION_HEADER_NAME]: await signLookupAttestation({
            tenantCode: 'pk-alpha',
            appointmentCode: APPOINTMENT_CODE,
            customerPhone: '0912345678',
          }),
        }
      ),
      routeContext()
    );
    expect(okRes.status).toBe(200);

    revokeWidgetSession(session.sessionId, session.expiresAt);
    const revokedRes = await PUT(
      rescheduleRequest(
        { newSlotId: 'slot-2' },
        {
          [WIDGET_SESSION_HEADER_NAME]: token,
          [LOOKUP_ATTESTATION_HEADER_NAME]: await signLookupAttestation({
            tenantCode: 'pk-alpha',
            appointmentCode: APPOINTMENT_CODE,
            customerPhone: '0912345678',
          }),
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

  it('allows code+phone and web OTP reschedule despite cross-Tenant or expired nt_widget_session cookie', async () => {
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

    // 1. Tenant B cookie + code+phone reschedule on Tenant A -> 200
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: betaWidgetToken });
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { ...backendAppointment, slotId: 'slot-2' } })
      );
    const crossTenantPhoneReschedule = await PUT(
      rescheduleRequest({ newSlotId: 'slot-2', customerPhone: '0912345678' }),
      routeContext()
    );
    expect(crossTenantPhoneReschedule.status).toBe(200);

    // 2. Expired same-Tenant cookie + explicit code+phone -> 200
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken });
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { ...backendAppointment, slotId: 'slot-2' } })
      );
    const staleCookiePhoneReschedule = await PUT(
      rescheduleRequest({ newSlotId: 'slot-2', customerPhone: '0912345678' }),
      routeContext()
    );
    expect(staleCookiePhoneReschedule.status).toBe(200);

    // 3. Expired same-Tenant cookie + valid web OTP -> 200
    setCookieState({
      [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken,
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: backendAppointment }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { ...backendAppointment, slotId: 'slot-2' } })
      );
    const staleCookieOtpReschedule = await PUT(
      rescheduleRequest({ newSlotId: 'slot-2' }),
      routeContext()
    );
    expect(staleCookieOtpReschedule.status).toBe(200);

    // 4. Expired same-Tenant cookie with no credentials -> 401 WIDGET_SESSION_EXPIRED
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken });
    const staleCookieNoCredsReschedule = await PUT(
      rescheduleRequest({ newSlotId: 'slot-2' }),
      routeContext()
    );
    expect(staleCookieNoCredsReschedule.status).toBe(401);
    expect(await staleCookieNoCredsReschedule.json()).toMatchObject({
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });
    resetWidgetRevokedSessionStore();
  });
});
