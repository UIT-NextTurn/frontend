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

import { GET } from './route';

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
  canModify: false,
};

function confirmationRequest(
  tenantSlug = 'pk-alpha',
  code = APPOINTMENT_CODE,
  headers: Readonly<Record<string, string>> = {}
): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/${tenantSlug}/appointments/${code}`, { headers });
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

async function attestationCookieValue(now?: Date): Promise<string> {
  return signLookupAttestation({
    tenantCode: 'pk-alpha',
    appointmentCode: APPOINTMENT_CODE,
    customerPhone: '0912345678',
    now,
  });
}

function mockBackendSuccess(): void {
  jest.spyOn(global, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ success: true, data: backendAppointment }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  );
}

describe('GET /api/public/[tenantSlug]/appointments/[appointmentCode]', () => {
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

  it('requires verification without revealing whether the Appointment exists', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await GET(confirmationRequest(), routeContext());
    const body = (await response.json()) as { message: string; requiresVerification: boolean };

    expect(response.status).toBe(401);
    expect(body.requiresVerification).toBe(true);
    expect(body.message).toBe('Vui lòng xác minh để xem thông tin lịch hẹn.');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('resolves through a valid lookup attestation and returns only Customer-safe fields', async () => {
    mockBackendSuccess();
    setCookieState({
      [getLookupAttestationCookieName('pk-alpha')]: await attestationCookieValue(),
    });

    const response = await GET(confirmationRequest(), routeContext());
    const body = (await response.json()) as {
      success: boolean;
      data: { appointment: Record<string, unknown>; qrReveal: { immediate: boolean } };
    };

    expect(response.status).toBe(200);
    expect(body.data.appointment).toMatchObject({
      appointmentCode: APPOINTMENT_CODE,
      serviceName: 'Khám tổng quát',
      customerPhoneMasked: '**** 5678',
      hasCustomerEmail: true,
      checkInWindow: { opensAt: '08:00', closesAt: '08:25' },
    });
    expect(body.data.qrReveal).toEqual({ immediate: true });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('appointment-uuid-1');
    expect(serialized).not.toContain('qr-secret-token');
    expect(serialized).not.toContain('guest@example.vn');
    expect(serialized).not.toContain('0912345678');

    const [url, init] = jest.mocked(global.fetch).mock.calls[0] ?? [];
    expect(String(url)).toContain('/api/v1/public/appointments/lookup?');
    expect(new Headers(init?.headers).get('x-tenant-code')).toBe('pk-alpha');
  });

  it('resolves through a matching authenticated session without re-OTP', async () => {
    mockBackendSuccess();
    setCookieState({ [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue() });

    const response = await GET(confirmationRequest(), routeContext());

    expect(response.status).toBe(200);
  });

  it('resolves through a valid lookup attestation even when an unrelated Customer session cookie is present', async () => {
    mockBackendSuccess();
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue('other@example.vn'),
      [getLookupAttestationCookieName('pk-alpha')]: await attestationCookieValue(),
    });

    const response = await GET(confirmationRequest(), routeContext());

    expect(response.status).toBe(200);
  });

  it('rejects an expired attestation as verification required', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    setCookieState({
      [getLookupAttestationCookieName('pk-alpha')]: await attestationCookieValue(
        new Date(Date.now() - 16 * 60 * 1000)
      ),
    });

    const response = await GET(confirmationRequest(), routeContext());

    expect(response.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns the generic 404 for a session email mismatch and for a missing Appointment', async () => {
    mockBackendSuccess();
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue('other@example.vn'),
    });

    const mismatch = await GET(confirmationRequest(), routeContext());
    expect(mismatch.status).toBe(404);
    const mismatchBody = (await mismatch.json()) as Record<string, unknown>;

    jest.restoreAllMocks();
    setCookieState({ [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue() });
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 404 }));

    const missing = await GET(confirmationRequest(), routeContext());
    expect(missing.status).toBe(404);
    expect((await missing.json()) as Record<string, unknown>).toEqual(mismatchBody);
  });

  it('validates the tenant slug and Appointment code before any lookup', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const badTenant = await GET(confirmationRequest('INVALID SLUG'), routeContext('INVALID SLUG'));
    expect(badTenant.status).toBe(400);

    const badCode = await GET(
      confirmationRequest('pk-alpha', 'bad'),
      routeContext('pk-alpha', 'bad')
    );
    expect(badCode.status).toBe(400);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('accepts Widget session cookie/header with phone-only SSO or X-NextTurn-Lookup-Attestation and rejects revoked Widget tokens', async () => {
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(SECRET);

    // 1. Phone-only Widget session (email: "") via X-NextTurn-Widget-Session alone
    const { token: phoneToken, session: phoneSession } = await signWidgetSessionToken(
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
    mockBackendSuccess();
    const phoneRes = await GET(
      confirmationRequest('pk-alpha', APPOINTMENT_CODE, {
        [WIDGET_SESSION_HEADER_NAME]: phoneToken,
      }),
      routeContext()
    );
    expect(phoneRes.status).toBe(200);

    // 2. Email-only Widget session via cookie + X-NextTurn-Lookup-Attestation header
    const { token: emailToken } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-widget-2',
        externalMemberId: 'MEM-2',
        fullName: 'Trần Thị B',
        email: 'guest@example.vn',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: emailToken });
    mockBackendSuccess();
    const emailRes = await GET(
      confirmationRequest('pk-alpha', APPOINTMENT_CODE, {
        [LOOKUP_ATTESTATION_HEADER_NAME]: await attestationCookieValue(),
      }),
      routeContext()
    );
    expect(emailRes.status).toBe(200);

    // 3. Revoked Widget session returns 401 WIDGET_SESSION_EXPIRED
    setCookieState({});
    revokeWidgetSession(phoneSession.sessionId, phoneSession.expiresAt);
    const revokedRes = await GET(
      confirmationRequest('pk-alpha', APPOINTMENT_CODE, {
        [WIDGET_SESSION_HEADER_NAME]: phoneToken,
      }),
      routeContext()
    );
    expect(revokedRes.status).toBe(401);
    expect(await revokedRes.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_SESSION_EXPIRED',
    });
    resetWidgetRevokedSessionStore();
  });

  it('allows cross-Tenant web OTP / attestation and lets expired Widget cookies fall through when web OTP or attestation exists', async () => {
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(SECRET);

    const { token: alphaToken } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-a',
        externalMemberId: 'MEM-A',
        fullName: 'Khach Alpha',
        email: 'alpha@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
      },
      config
    );
    const { token: expiredAlphaToken, session: expiredAlphaSession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-alpha',
        userId: 'usr-a-old',
        externalMemberId: 'MEM-A-OLD',
        fullName: 'Khach Alpha Old',
        email: 'old@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec: 1_000,
      },
      config
    );
    revokeWidgetSession(expiredAlphaSession.sessionId, expiredAlphaSession.expiresAt);

    // 1. Tenant A cookie does not break Tenant B code+phone attestation confirmation
    const betaAttestation = await signLookupAttestation(
      {
        tenantCode: 'pk-beta',
        appointmentCode: APPOINTMENT_CODE,
        customerPhone: '0912345678',
      },
      config
    );
    setCookieState({
      [WIDGET_SESSION_COOKIE_NAME]: alphaToken,
      [getLookupAttestationCookieName('pk-beta')]: betaAttestation,
    });
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { ...backendAppointment, tenantCode: 'pk-beta' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    const crossTenantRes = await GET(
      confirmationRequest('pk-beta', APPOINTMENT_CODE),
      routeContext('pk-beta', APPOINTMENT_CODE)
    );
    expect(crossTenantRes.status).toBe(200);

    // 2. Expired same-Tenant cookie does not break valid web OTP session
    setCookieState({
      [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken,
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(),
    });
    mockBackendSuccess();
    const staleWithOtpRes = await GET(confirmationRequest(), routeContext());
    expect(staleWithOtpRes.status).toBe(200);

    // 3. Expired same-Tenant cookie with no web OTP or attestation still returns 401 WIDGET_SESSION_EXPIRED
    setCookieState({ [WIDGET_SESSION_COOKIE_NAME]: expiredAlphaToken });
    const staleNoCredsRes = await GET(confirmationRequest(), routeContext());
    expect(staleNoCredsRes.status).toBe(401);
    expect(await staleNoCredsRes.json()).toMatchObject({ errorCode: 'WIDGET_SESSION_EXPIRED' });
    resetWidgetRevokedSessionStore();
  });
});
