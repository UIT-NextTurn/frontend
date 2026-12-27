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
  signLookupAttestation,
} from '@/features/appointments/lookup-attestation';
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
const INTERNAL_CODE_PATTERN =
  /\b(?:SYS|AUTH|TENANT|STF|SVC|CAL|APPT|TICKET|QUEUE|COUNTER|CHECKIN|FEEDBACK|NOTIF|DASH|ADMIN)_\d{3}\b/;

const backendAppointment = {
  id: 'appointment-uuid-1',
  appointmentCode: 'APT-20261211-0007',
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

function buildBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    appointmentCode: 'APT-20261211-0007',
    customerPhone: '0912345678',
    ...overrides,
  };
}

function lookupRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/pk-alpha/appointments/lookup`, {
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

function routeContext(tenantSlug = 'pk-alpha'): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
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

function setCookieState(state: Record<string, string | undefined>): void {
  mockCookieGet.mockImplementation((name: string) => {
    const value = state[name];
    return value === undefined ? undefined : { name, value };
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

describe('POST /api/public/[tenantSlug]/appointments/lookup', () => {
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

  it('rejects CSRF violations before contacting the backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await POST(
      lookupRequest(buildBody(), { origin: 'https://attacker.example' }),
      routeContext()
    );

    expect(response.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects malformed and extra payload fields without contacting the backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const malformed = await POST(
      lookupRequest({ appointmentCode: 'nope', customerPhone: '1' }),
      routeContext()
    );
    expect(malformed.status).toBe(400);
    const body = (await malformed.json()) as {
      data: Record<string, string>;
      message: string;
      errorCode: string;
    };
    expect(body.data.appointmentCode).toBeDefined();
    expect(body.data.customerPhone).toBeDefined();
    expect(body.errorCode).toBe('SYS_002');

    const injected = await POST(
      lookupRequest(buildBody({ appointmentId: 'appointment-uuid-1' })),
      routeContext()
    );
    expect(injected.status).toBe(400);

    const invalidJson = await POST(lookupRequest('{not-json'), routeContext());
    expect(invalidJson.status).toBe(400);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns a Customer-safe projection, hides appointmentId and QR, and issues a short-lived attestation', async () => {
    mockBackendSuccess();

    const response = await POST(lookupRequest(buildBody()), routeContext());
    const body = (await response.json()) as {
      success: boolean;
      data: {
        appointment: Record<string, unknown>;
        qrReveal: { immediate: boolean };
      };
    };

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.appointment).toMatchObject({
      appointmentCode: 'APT-20261211-0007',
      tenantName: 'Phòng khám Alpha',
      serviceName: 'Khám tổng quát',
      workDate: '2026-01-12',
      slotStart: '08:15',
      requestedProviderName: 'BS. Nguyễn Thị Lan',
      customerPhoneMasked: '**** 5678',
      hasCustomerEmail: true,
      canModify: true,
    });
    expect(body.data.qrReveal).toEqual({ immediate: true });

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('appointment-uuid-1');
    expect(serialized).not.toContain('qr-secret-token');
    expect(serialized).not.toContain('guest@example.vn');
    expect(serialized).not.toContain('0912345678');
    expect(serialized).not.toMatch(INTERNAL_CODE_PATTERN);

    const setCookie = response.headers
      .getSetCookie()
      .find((header) => header.startsWith(`${getLookupAttestationCookieName('pk-alpha')}=`));
    expect(setCookie).toBeDefined();
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Max-Age=900');
    expect(setCookie).toContain('SameSite=lax');
  });

  it('returns 404 when the backend cannot find a matching Appointment', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 404 }));

    const missing = await POST(lookupRequest(buildBody()), routeContext());
    expect(missing.status).toBe(404);
    const missingBody = (await missing.json()) as Record<string, unknown>;
    expect(missingBody.message).toBe(
      'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.'
    );
  });

  it('allows explicit code-and-phone lookup for delegated and legacy email-less Appointments even when an unrelated session cookie is present', async () => {
    mockBackendSuccess();
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(
        'other@example.vn',
        '0900000000'
      ),
    });

    const delegated = await POST(lookupRequest(buildBody()), routeContext());
    expect(delegated.status).toBe(200);
    expect(
      delegated.headers
        .getSetCookie()
        .some((header) => header.startsWith(`${getLookupAttestationCookieName('pk-alpha')}=`))
    ).toBe(true);

    jest.restoreAllMocks();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { ...backendAppointment, customerEmail: null },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue(
        'email-only@example.vn',
        undefined
      ),
    });

    const legacy = await POST(lookupRequest(buildBody()), routeContext());
    expect(legacy.status).toBe(200);
    expect(
      legacy.headers
        .getSetCookie()
        .some((header) => header.startsWith(`${getLookupAttestationCookieName('pk-alpha')}=`))
    ).toBe(true);
  });

  it('resolves successfully for a matching authenticated session', async () => {
    mockBackendSuccess();
    setCookieState({ [CUSTOMER_COOKIE_NAMES.sessionMeta]: await sessionCookieValue() });

    const response = await POST(lookupRequest(buildBody()), routeContext());

    expect(response.status).toBe(200);
  });

  it('rate limits repeated lookups with dynamic seconds and no internal codes', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockImplementation(
        async () => new Response(JSON.stringify({ success: false }), { status: 404 })
      );

    let lastResponse: Response | null = null;
    for (let attempt = 0; attempt < 16; attempt += 1) {
      lastResponse = await POST(lookupRequest(buildBody()), routeContext());
    }

    expect(lastResponse?.status).toBe(429);
    expect(lastResponse?.headers.get('retry-after')).toMatch(/^\d+$/);
    const body = (await lastResponse?.json()) as {
      message: string;
      retryAfterSeconds: number;
    };
    expect(body.message).toMatch(/Vui lòng thử lại sau \d+ giây\./);
    expect(body.message).not.toMatch(INTERNAL_CODE_PATTERN);
    expect(body.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('maps upstream rate limiting and unavailability without leaking raw codes', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errorCode: 'SYS_001' }), {
        status: 429,
        headers: { 'retry-after': '12' },
      })
    );

    const limited = await POST(lookupRequest(buildBody()), routeContext());
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('12');
    const limitedBody = (await limited.json()) as { message: string };
    expect(limitedBody.message).toContain('12 giây');
    expect(limitedBody.message).not.toMatch(INTERNAL_CODE_PATTERN);

    jest.restoreAllMocks();
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));

    const unavailable = await POST(lookupRequest(buildBody()), routeContext());
    expect(unavailable.status).toBe(503);
    const unavailableBody = (await unavailable.json()) as { message: string };
    expect(unavailableBody.message).toBe(
      'Không thể kết nối đến nền tảng tra cứu lịch hẹn. Vui lòng thử lại sau.'
    );
  });

  it('rejects an invalid Tenant slug', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await POST(lookupRequest(buildBody()), routeContext('INVALID SLUG'));

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not depend on the attestation cookie for lookup', async () => {
    mockBackendSuccess();
    setCookieState({
      [getLookupAttestationCookieName('pk-alpha')]: await signLookupAttestation({
        tenantCode: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
        customerPhone: '0912345678',
      }),
    });

    const response = await POST(lookupRequest(buildBody()), routeContext());
    expect(response.status).toBe(200);
  });

  it('fails closed when the signing secret is missing and no attestation can be issued', async () => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
    mockBackendSuccess();

    const response = await POST(lookupRequest(buildBody()), routeContext());

    expect(response.status).toBe(503);
    const body = (await response.json()) as { message: string };
    expect(body.message).toBe(
      'Không thể kết nối đến nền tảng tra cứu lịch hẹn. Vui lòng thử lại sau.'
    );
  });
});
