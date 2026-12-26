/** @jest-environment node */

import {
  CUSTOMER_COOKIE_NAMES,
  signCustomerSessionStore,
  type CustomerSessionStore,
} from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';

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
  requestedProviderId: null,
  requestedProviderName: null,
  qrToken: 'qr-secret-token',
  status: 'CONFIRMED',
  canModify: true,
};

function revealRequest(
  body?: unknown,
  headers: Record<string, string> = {},
  tenantSlug = 'pk-alpha',
  appointmentCode = APPOINTMENT_CODE
): Request {
  return new Request(
    `${LOCAL_ORIGIN}/api/public/${tenantSlug}/appointments/${appointmentCode}/qr`,
    {
      method: 'POST',
      headers: {
        origin: LOCAL_ORIGIN,
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }
  );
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

async function attestationCookieValue(): Promise<string> {
  return signLookupAttestation({
    tenantCode: 'pk-alpha',
    appointmentCode: APPOINTMENT_CODE,
    customerPhone: '0912345678',
  });
}

function mockBackendSuccess(overrides: Record<string, unknown> = {}): void {
  jest.spyOn(global, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ success: true, data: { ...backendAppointment, ...overrides } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  );
}

describe('POST /api/public/[tenantSlug]/appointments/[appointmentCode]/qr', () => {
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
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
    resetDefaultRateLimitStore();
    jest.restoreAllMocks();
  });

  it('rejects CSRF violations before any credential resolution', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await POST(
      revealRequest({}, { origin: 'https://attacker.example' }),
      routeContext()
    );

    expect(response.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('requires verification when no session, attestation, or phone is available', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await POST(revealRequest(), routeContext());
    const body = (await response.json()) as { requiresVerification: boolean; message: string };

    expect(response.status).toBe(401);
    expect(body.requiresVerification).toBe(true);
    expect(body.message).toBe('Vui lòng xác minh để hiện mã QR của lịch hẹn.');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reveals in memory for a matching session without re-OTP and returns only the QR token', async () => {
    mockBackendSuccess();
    setCookieState({ [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue() });

    const response = await POST(revealRequest(), routeContext());
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true, data: { qrToken: 'qr-secret-token' } });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('appointment-uuid-1');
    expect(serialized).not.toContain('0912345678');
    expect(serialized).not.toContain('guest@example.vn');
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it('reveals through a valid lookup attestation without a session', async () => {
    mockBackendSuccess();
    setCookieState({
      [getLookupAttestationCookieName('pk-alpha')]: await attestationCookieValue(),
    });

    const response = await POST(revealRequest(), routeContext());

    expect(response.status).toBe(200);
  });

  it('reveals through a valid lookup attestation or inline phone even when an unrelated session cookie is present', async () => {
    mockBackendSuccess();
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue('other@example.vn'),
      [getLookupAttestationCookieName('pk-alpha')]: await attestationCookieValue(),
    });

    const withAttestation = await POST(revealRequest(), routeContext());
    expect(withAttestation.status).toBe(200);

    jest.restoreAllMocks();
    mockBackendSuccess({ customerEmail: null });
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue('email-only@example.vn'),
    });

    const withInlinePhone = await POST(
      revealRequest({ customerPhone: '0912345678' }),
      routeContext()
    );
    expect(withInlinePhone.status).toBe(200);
  });

  it('reveals through inline code-and-phone verification for unauthenticated or legacy Appointments', async () => {
    mockBackendSuccess({ customerEmail: null });
    const fetchSpy = jest.mocked(global.fetch);

    const response = await POST(revealRequest({ customerPhone: '0912345678' }), routeContext());

    expect(response.status).toBe(200);
    const [url] = fetchSpy.mock.calls[0] ?? [];
    expect(String(url)).toContain('customerPhone=0912345678');
  });

  it('returns a generic 404 for mismatched session contacts and missing Appointments', async () => {
    mockBackendSuccess();
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue('other@example.vn'),
    });

    const mismatch = await POST(revealRequest(), routeContext());
    expect(mismatch.status).toBe(404);
    const mismatchBody = (await mismatch.json()) as Record<string, unknown>;

    jest.restoreAllMocks();
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 404 }));

    const missing = await POST(revealRequest({ customerPhone: '0912345678' }), routeContext());
    expect(missing.status).toBe(404);
    expect((await missing.json()) as Record<string, unknown>).toEqual(mismatchBody);
  });

  it('treats a missing qrToken as a generic not-found and rejects invalid phone bodies', async () => {
    mockBackendSuccess({ qrToken: null });

    const missingQr = await POST(revealRequest({ customerPhone: '0912345678' }), routeContext());
    expect(missingQr.status).toBe(404);

    jest.restoreAllMocks();
    const fetchSpy = jest.spyOn(global, 'fetch');
    const invalidPhone = await POST(revealRequest({ customerPhone: '123' }), routeContext());
    expect(invalidPhone.status).toBe(400);
    const body = (await invalidPhone.json()) as { data: Record<string, string> };
    expect(body.data.customerPhone).toBeDefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('validates the tenant slug, Appointment code, and body JSON before credential resolution', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const badTenant = await POST(
      revealRequest({}, {}, 'INVALID SLUG'),
      routeContext('INVALID SLUG')
    );
    expect(badTenant.status).toBe(400);

    const badCode = await POST(
      revealRequest({}, {}, 'pk-alpha', 'bad'),
      routeContext('pk-alpha', 'bad')
    );
    expect(badCode.status).toBe(400);

    const invalidJson = await POST(revealRequest('{not-json'), routeContext());
    expect(invalidJson.status).toBe(400);

    const injected = await POST(
      revealRequest({ customerPhone: '0912345678', appointmentId: 'appointment-uuid-1' }),
      routeContext()
    );
    expect(injected.status).toBe(400);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reveals qrToken via X-NextTurn-Widget-Session and rejects revoked Widget tokens', async () => {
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

    mockBackendSuccess();
    const okRes = await POST(
      revealRequest(
        {},
        {
          [WIDGET_SESSION_HEADER_NAME]: token,
          [LOOKUP_ATTESTATION_HEADER_NAME]: await attestationCookieValue(),
        }
      ),
      routeContext()
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      success: true,
      data: { qrToken: 'qr-secret-token' },
    });

    revokeWidgetSession(session.sessionId, session.expiresAt);
    const revokedRes = await POST(
      revealRequest(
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

  it('allows code+phone and web OTP QR reveal despite cross-Tenant or expired nt_widget_session cookie', async () => {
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

    // 1. Tenant B widget cookie + unauthenticated code+phone QR reveal on Tenant A -> 200
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: betaWidgetToken });
    mockBackendSuccess();
    const crossTenantPhoneRes = await POST(
      revealRequest({ customerPhone: '0912345678' }),
      routeContext()
    );
    expect(crossTenantPhoneRes.status).toBe(200);

    // 2. Expired same-Tenant widget cookie + explicit code+phone -> 200
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken });
    mockBackendSuccess();
    const staleCookiePhoneRes = await POST(
      revealRequest({ customerPhone: '0912345678' }),
      routeContext()
    );
    expect(staleCookiePhoneRes.status).toBe(200);

    // 3. Expired same-Tenant widget cookie + valid web OTP -> 200
    setCookieState({
      [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken,
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });
    mockBackendSuccess();
    const staleCookieOtpRes = await POST(revealRequest({}), routeContext());
    expect(staleCookieOtpRes.status).toBe(200);

    // 4. Expired same-Tenant widget cookie with NO credentials -> 401 WIDGET_SESSION_EXPIRED
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken });
    const staleCookieNoCredsRes = await POST(revealRequest({}), routeContext());
    expect(staleCookieNoCredsRes.status).toBe(401);
    expect(await staleCookieNoCredsRes.json()).toMatchObject({
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });
    resetWidgetRevokedSessionStore();
  });
});
