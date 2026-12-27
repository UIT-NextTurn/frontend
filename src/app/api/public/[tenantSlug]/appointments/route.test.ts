/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  getLookupAttestationCookieName,
  readLookupAttestation,
} from '@/features/appointments/lookup-attestation';
import {
  getBookingContactCookieName,
  resetConsumedBookingContactStore,
  signBookingContactAssertion,
} from '@/lib/auth/booking-contact-assertion';
import {
  CUSTOMER_COOKIE_NAMES,
  upsertCustomerTenantSession,
  verifyCustomerSessionStore,
} from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';
import {
  resetWidgetRevokedSessionStore,
  revokeWidgetSession,
  signWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
  WIDGET_SESSION_HEADER_NAME,
} from '@/lib/widget/widget-session';

import { POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

const SECRET_V1 = 'v1:11111111111111111111111111111111';
const BACKEND_ORIGIN = 'http://backend.internal:8080';

function routeContext(tenantSlug = 'pk-alpha'): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

function makeCreateRequest(body: unknown, headers: Readonly<Record<string, string>> = {}): Request {
  return new Request('http://localhost:3000/api/public/pk-alpha/appointments', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function extractCookieValue(setCookieHeader: string): string {
  const firstSemi = setCookieHeader.indexOf(';');
  const eqIndex = setCookieHeader.indexOf('=');
  const rawValue =
    firstSemi >= 0
      ? setCookieHeader.slice(eqIndex + 1, firstSemi)
      : setCookieHeader.slice(eqIndex + 1);
  return decodeURIComponent(rawValue);
}

async function mockAuthenticatedSession(verifiedEmail = 'guest@example.vn'): Promise<void> {
  const config = parseCustomerSessionSecret(SECRET_V1);
  const res = NextResponse.json({ ok: true });
  await upsertCustomerTenantSession(res, {
    tenantCode: 'pk-alpha',
    userId: 'user-1',
    verifiedEmail,
    accessToken: 'eyJ.real.token',
    secretConfig: config,
  });
  const metaHeader = res.headers
    .getSetCookie()
    .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`));
  const metaValue = extractCookieValue(metaHeader ?? '');
  mockCookieGet.mockImplementation((name: string) =>
    name === CUSTOMER_COOKIE_NAMES.sessionMeta ? { name, value: metaValue } : undefined
  );
}

const validPayload = {
  slotId: 'slot-1',
  holdingToken: 'hold-tok-1',
  customerName: 'Nguyễn Văn An',
  customerPhone: '0901234567',
  customerEmail: 'guest@example.vn',
  notes: 'Khám buổi sáng',
};

describe('POST /api/public/[tenantSlug]/appointments', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: BACKEND_ORIGIN,
      CUSTOMER_SESSION_SECRET: SECRET_V1,
    };
    mockCookieGet.mockReset();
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

  it('rejects CSRF violations, unauthenticated callers, and email mismatches with 400 SYS_002', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const badOrigin = await POST(
      makeCreateRequest(validPayload, { origin: 'https://attacker.example' }),
      routeContext()
    );
    expect(badOrigin.status).toBe(403);

    const unauth = await POST(makeCreateRequest(validPayload), routeContext());
    expect(unauth.status).toBe(401);

    await mockAuthenticatedSession('verified@example.vn');
    const mismatchedEmail = await POST(
      makeCreateRequest({ ...validPayload, customerEmail: 'other@example.vn' }),
      routeContext()
    );
    expect(mismatchedEmail.status).toBe(400);
    await expect(mismatchedEmail.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_002',
      data: {
        customerEmail: expect.stringContaining('email đã xác minh'),
      },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('creates appointment, omits requestedProviderId when pooled, strips appointmentId/qrToken, and binds claimedPhone', async () => {
    await mockAuthenticatedSession('guest@example.vn');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'secret-appointment-uuid',
            appointmentCode: 'APT-20261212-0001',
            tenantCode: 'pk-alpha',
            tenantName: 'Phòng khám Alpha',
            userId: 'secret-user-uuid',
            serviceId: 'svc-1',
            serviceCode: 'SVC-001',
            serviceName: 'Khám tổng quát',
            slotId: 'slot-1',
            workDate: '2026-12-12',
            slotStart: '09:00:00',
            slotEnd: '09:30:00',
            customerName: 'Nguyễn Văn An',
            customerPhone: '0901234567',
            customerEmail: 'guest@example.vn',
            qrToken: 'secret-qr-token',
            status: 'CONFIRMED',
            canModify: true,
            createdAt: '2026-12-11T10:00:00Z',
          },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(makeCreateRequest(validPayload), routeContext());
    expect(response.status).toBe(201);

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/appointments`);
    expect(new Headers(init?.headers).get('x-tenant-code')).toBe('pk-alpha');
    const sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sentBody.requestedProviderId).toBeUndefined();

    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.appointment.appointmentCode).toBe('APT-20261212-0001');
    expect(body.data.appointment.customerPhoneMasked).toBe('090****567');
    expect(body.data.session.claimedPhone).toBe('0901234567');
    expect(JSON.stringify(body)).not.toContain('secret-appointment-uuid');
    expect(JSON.stringify(body)).not.toContain('secret-user-uuid');
    expect(JSON.stringify(body)).not.toContain('secret-qr-token');

    const setCookies = response.headers.getSetCookie();
    const metaCookie = setCookies.find((item) =>
      item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`)
    );
    expect(metaCookie).toBeTruthy();
    const decoded = await verifyCustomerSessionStore(
      extractCookieValue(metaCookie ?? ''),
      parseCustomerSessionSecret(SECRET_V1)
    );
    expect(decoded?.sessionsByTenant['pk-alpha']?.claimedPhone).toBe('0901234567');
  });

  it('forwards requestedProviderId when explicit and surfaces APPT_017 without exposing internal code', async () => {
    await mockAuthenticatedSession('guest@example.vn');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'APPT_017',
          message: 'Specialist unavailable (APPT_017)',
        }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeCreateRequest({ ...validPayload, requestedProviderId: 'sp-1' }),
      routeContext()
    );

    expect(response.status).toBe(400);
    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(sentBody.requestedProviderId).toBe('sp-1');

    const body = await response.json();
    expect(body.errorCode).toBe('APPT_017');
    expect(body.message).toContain('Để cơ sở sắp xếp');
    expect(body.message).not.toContain('APPT_017');
  });

  it('rejects malformed JSON, invalid field validation, invalid tenant slug, and backend connectivity errors', async () => {
    const badTenant = await POST(makeCreateRequest(validPayload), routeContext('BAD'));
    expect(badTenant.status).toBe(400);

    const badJson = await POST(makeCreateRequest('{invalid'), routeContext());
    expect(badJson.status).toBe(400);

    const badFields = await POST(
      makeCreateRequest({
        ...validPayload,
        customerName: 'A',
        customerPhone: '123',
      }),
      routeContext()
    );
    expect(badFields.status).toBe(400);
    await expect(badFields.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_002',
      data: {
        customerName: expect.any(String),
        customerPhone: expect.any(String),
      },
    });

    await mockAuthenticatedSession('guest@example.vn');
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
    const netErr = await POST(makeCreateRequest(validPayload), routeContext());
    expect(netErr.status).toBe(503);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>502</html>', { status: 502 }));
    const badUpstream = await POST(makeCreateRequest(validPayload), routeContext());
    expect(badUpstream.status).toBe(502);
  });

  it('creates delegated appointment, consumes nt_booking_contact, rejects replay, leaves initiating session untouched, and issues lookup attestation', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const selfRes = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(selfRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-self-1',
      verifiedEmail: 'self@example.vn',
      claimedPhone: '0909999999',
      accessToken: 'eyJ.self.token',
      secretConfig: config,
    });
    const selfMeta = extractCookieValue(
      selfRes.headers
        .getSetCookie()
        .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`)) ?? ''
    );

    const signedContact = await signBookingContactAssertion(
      {
        tenantCode: 'pk-alpha',
        userId: 'user-recipient-2',
        verifiedEmail: 'recipient@example.vn',
        secretConfig: config,
      },
      config
    );

    mockCookieGet.mockImplementation((name: string) => {
      if (name === CUSTOMER_COOKIE_NAMES.sessionMeta) {
        return { name, value: selfMeta };
      }
      if (name === getBookingContactCookieName('pk-alpha')) {
        return { name, value: signedContact };
      }
      return undefined;
    });

    const mismatchRes = await POST(
      makeCreateRequest({
        ...validPayload,
        customerEmail: 'wrong@example.vn',
        bookingMode: 'delegated',
      }),
      routeContext()
    );
    expect(mismatchRes.status).toBe(400);

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'secret-delegated-uuid',
            appointmentCode: 'APT-20261212-0009',
            tenantCode: 'pk-alpha',
            tenantName: 'Phòng khám Alpha',
            userId: 'user-recipient-2',
            serviceId: 'svc-1',
            serviceCode: 'SVC-001',
            serviceName: 'Khám tổng quát',
            slotId: 'slot-1',
            workDate: '2026-12-12',
            slotStart: '09:00:00',
            slotEnd: '09:30:00',
            customerName: 'Trần Thị Bình',
            customerPhone: '0912345678',
            customerEmail: 'recipient@example.vn',
            qrToken: 'secret-qr',
            status: 'CONFIRMED',
            canModify: true,
            createdAt: '2026-12-11T10:00:00Z',
          },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } }
      )
    );

    const delegatedRes = await POST(
      makeCreateRequest({
        ...validPayload,
        customerName: 'Trần Thị Bình',
        customerPhone: '0912345678',
        customerEmail: 'recipient@example.vn',
        bookingMode: 'delegated',
      }),
      routeContext()
    );

    expect(delegatedRes.status).toBe(201);
    const body = await delegatedRes.json();
    expect(body.data.appointment).toMatchObject({
      appointmentCode: 'APT-20261212-0009',
      customerName: 'Trần Thị Bình',
      customerPhoneMasked: '091****678',
      bookedFor: 'other',
    });
    expect(body.data.session.verifiedEmail).toBe('recipient@example.vn');
    expect(body.data.session.claimedPhone).toBeUndefined();

    const setCookies = delegatedRes.headers.getSetCookie();
    expect(
      setCookies.some((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`))
    ).toBe(false);
    const clearedContact = setCookies.find((item) =>
      item.startsWith(`${getBookingContactCookieName('pk-alpha')}=`)
    );
    expect(clearedContact).toContain('Max-Age=0');
    const lookupAttestation = setCookies.find((item) =>
      item.startsWith(`${getLookupAttestationCookieName('pk-alpha')}=`)
    );
    expect(lookupAttestation).toBeTruthy();

    const replayRes = await POST(
      makeCreateRequest({
        ...validPayload,
        customerName: 'Trần Thị Bình',
        customerPhone: '0912345678',
        customerEmail: 'recipient@example.vn',
        bookingMode: 'delegated',
      }),
      routeContext()
    );
    expect(replayRes.status).toBe(401);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects changing customerPhone on repeat self-bookings with 400 SYS_002 when claimedPhone is already bound', async () => {
    const config = parseCustomerSessionSecret(SECRET_V1);
    const seedRes = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-alpha',
      userId: 'user-1',
      verifiedEmail: 'guest@example.vn',
      claimedPhone: '0901234567',
      accessToken: 'eyJ.customer.token',
      secretConfig: config,
    });
    const metaCookie = seedRes.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`));
    const rawMeta = decodeURIComponent(
      (metaCookie ?? '').slice((metaCookie ?? '').indexOf('=') + 1).split(';')[0] ?? ''
    );
    mockCookieGet.mockImplementation((name: string) =>
      name === CUSTOMER_COOKIE_NAMES.sessionMeta ? { name, value: rawMeta } : undefined
    );

    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await POST(
      makeCreateRequest({
        ...validPayload,
        customerPhone: '0999888777',
      }),
      routeContext()
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_002',
      data: { customerPhone: expect.any(String) },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('creates Appointments via X-NextTurn-Widget-Session without nt_customer_* cookies, supports phone-only Widget SSO, and rejects revoked tokens', async () => {
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(SECRET_V1);

    // 1. Phone-only Widget SSO (email: "", phoneNumber: "0901234567"): locks phone, allows customerEmail
    const { token: phoneOnlyToken, session: phoneOnlySession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-widget-phone',
        externalMemberId: 'MEM-PHONE',
        fullName: 'Nguyễn Văn Khách',
        email: '',
        phoneNumber: '0901234567',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    const fetchSpy = jest.spyOn(global, 'fetch');
    // Reject changing phone when Widget SSO asserted phoneNumber
    const mismatchedPhoneRes = await POST(
      makeCreateRequest(
        {
          ...validPayload,
          customerPhone: '0999888777',
          customerEmail: 'customer.provided@example.vn',
        },
        { [WIDGET_SESSION_HEADER_NAME]: phoneOnlyToken }
      ),
      routeContext()
    );
    expect(mismatchedPhoneRes.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'appt-uuid-widget-1',
            appointmentCode: 'APT-20261220-0001',
            tenantCode: 'pk-alpha',
            tenantName: 'Phòng khám Alpha',
            serviceId: 'svc-1',
            serviceCode: 'SVC-01',
            serviceName: 'Khám tổng quát',
            slotId: 'slot-1',
            workDate: '2026-12-20',
            slotStart: '09:00:00',
            slotEnd: '09:30:00',
            customerName: 'Nguyễn Văn Khách',
            customerPhone: '0901234567',
            customerEmail: 'customer.provided@example.vn',
            qrToken: 'qr-secret-widget',
            status: 'CONFIRMED',
            canModify: true,
            createdAt: '2026-12-13T10:00:00.000Z',
          },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } }
      )
    );

    const okPhoneOnlyRes = await POST(
      makeCreateRequest(
        {
          ...validPayload,
          customerName: 'Nguyễn Văn Khách',
          customerPhone: '0901234567',
          customerEmail: 'customer.provided@example.vn',
        },
        { [WIDGET_SESSION_HEADER_NAME]: phoneOnlyToken }
      ),
      routeContext()
    );
    expect(okPhoneOnlyRes.status).toBe(201);
    const okCookies = okPhoneOnlyRes.headers.getSetCookie();
    expect(okCookies.some((c) => c.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`))).toBe(
      false
    );
    expect(okCookies.some((c) => c.startsWith(`${CUSTOMER_COOKIE_NAMES.accessToken}=`))).toBe(
      false
    );

    const okBody = await okPhoneOnlyRes.json();
    expect(okBody.data.session).toMatchObject({
      source: 'widget',
      verifiedEmail: 'customer.provided@example.vn',
      claimedPhone: '0901234567',
      ledgerScope: phoneOnlySession.ledgerScope,
    });
    expect(okBody.data.lookupAttestationToken).toBeTruthy();
    const decodedAttestation = await readLookupAttestation(okBody.data.lookupAttestationToken, {
      tenantCode: 'pk-alpha',
      appointmentCode: 'APT-20261220-0001',
      secretConfig: config,
    });
    expect(decodedAttestation?.customerPhone).toBe('0901234567');

    // 2. Email-only Widget SSO: enforces email match and rejects revoked tokens
    const { token: emailOnlyToken, session: emailOnlySession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-widget-email',
        externalMemberId: 'MEM-EMAIL',
        fullName: 'Trần Thị B',
        email: 'locked@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );
    const emailMismatchRes = await POST(
      makeCreateRequest(
        { ...validPayload, customerEmail: 'other@example.com' },
        { [WIDGET_SESSION_HEADER_NAME]: emailOnlyToken }
      ),
      routeContext()
    );
    expect(emailMismatchRes.status).toBe(400);

    revokeWidgetSession(emailOnlySession.sessionId, emailOnlySession.expiresAt);
    const revokedRes = await POST(
      makeCreateRequest(
        { ...validPayload, customerEmail: 'locked@example.com' },
        { [WIDGET_SESSION_HEADER_NAME]: emailOnlyToken }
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

  it('isolates cross-Tenant nt_widget_session cookies and lets expired/revoked Widget cookies fall through to web OTP sessions', async () => {
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(SECRET_V1);

    const seedRes = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-beta',
      userId: 'user-beta-1',
      verifiedEmail: 'guest@example.vn',
      accessToken: 'eyJ.beta.token',
      secretConfig: config,
    });
    const betaMetaHeader = seedRes.headers
      .getSetCookie()
      .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`));
    const betaMetaValue = extractCookieValue(betaMetaHeader ?? '');

    const { token: alphaWidgetToken } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-widget-a',
        externalMemberId: 'MEM-A',
        fullName: 'Khach Alpha',
        email: 'alpha@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 'appt-uuid-beta',
              appointmentCode: 'APT-20261220-0002',
              tenantCode: 'pk-beta',
              tenantName: 'Phòng khám Beta',
              serviceId: 'svc-1',
              serviceCode: 'SVC-01',
              serviceName: 'Khám tổng quát',
              slotId: 'slot-1',
              workDate: '2026-12-20',
              slotStart: '09:00:00',
              slotEnd: '09:30:00',
              customerName: 'Nguyễn Văn An',
              customerPhone: '0901234567',
              customerEmail: 'guest@example.vn',
              qrToken: 'qr-secret-beta',
              status: 'CONFIRMED',
              canModify: true,
              createdAt: '2026-12-13T10:00:00.000Z',
            },
          }),
          { status: 201, headers: { 'content-type': 'application/json' } }
        )
    );

    // Tenant A cookie with no Tenant B OTP -> 401 AUTH_008
    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: alphaWidgetToken } : undefined
    );
    const crossTenantUnauthRes = await POST(
      makeCreateRequest(validPayload),
      routeContext('pk-beta')
    );
    expect(crossTenantUnauthRes.status).toBe(401);
    expect(await crossTenantUnauthRes.json()).toMatchObject({ errorCode: 'AUTH_008' });

    // Tenant A cookie with Tenant B web OTP -> 201
    mockCookieGet.mockImplementation((name: string) => {
      if (name === WIDGET_SESSION_COOKIE_NAME) return { name, value: alphaWidgetToken };
      if (name === CUSTOMER_COOKIE_NAMES.sessionMeta) return { name, value: betaMetaValue };
      return undefined;
    });
    const crossTenantWebRes = await POST(makeCreateRequest(validPayload), routeContext('pk-beta'));
    expect(crossTenantWebRes.status).toBe(201);

    // Expired/revoked same-Tenant widget cookie with valid web OTP -> 201
    const { token: expiredBetaToken, session: expiredBetaSession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-beta',
        userId: 'usr-widget-b',
        externalMemberId: 'MEM-B',
        fullName: 'Khach Beta',
        email: 'widget@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec: 1_000,
      },
      config
    );
    revokeWidgetSession(expiredBetaSession.sessionId, expiredBetaSession.expiresAt);
    mockCookieGet.mockImplementation((name: string) => {
      if (name === WIDGET_SESSION_COOKIE_NAME) return { name, value: expiredBetaToken };
      if (name === CUSTOMER_COOKIE_NAMES.sessionMeta) return { name, value: betaMetaValue };
      return undefined;
    });
    const staleCookieWithOtpRes = await POST(
      makeCreateRequest(validPayload),
      routeContext('pk-beta')
    );
    expect(staleCookieWithOtpRes.status).toBe(201);

    // Expired same-Tenant cookie with no web OTP -> 401 WIDGET_SESSION_EXPIRED
    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: expiredBetaToken } : undefined
    );
    const staleCookieNoOtpRes = await POST(
      makeCreateRequest(validPayload),
      routeContext('pk-beta')
    );
    expect(staleCookieNoOtpRes.status).toBe(401);
    expect(await staleCookieNoOtpRes.json()).toMatchObject({ errorCode: 'WIDGET_SESSION_EXPIRED' });

    // Explicit header failure even with web OTP -> 401 WIDGET_SESSION_EXPIRED
    mockCookieGet.mockImplementation((name: string) =>
      name === CUSTOMER_COOKIE_NAMES.sessionMeta ? { name, value: betaMetaValue } : undefined
    );
    const expiredHeaderWithOtpRes = await POST(
      makeCreateRequest(validPayload, { [WIDGET_SESSION_HEADER_NAME]: expiredBetaToken }),
      routeContext('pk-beta')
    );
    expect(expiredHeaderWithOtpRes.status).toBe(401);
    expect(await expiredHeaderWithOtpRes.json()).toMatchObject({
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    resetWidgetRevokedSessionStore();
  });
});
