/** @jest-environment node */

import {
  CUSTOMER_COOKIE_NAMES,
  signCustomerSessionStore,
  type CustomerSessionStore,
} from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';
import { parseCustomerSessionSecret } from '@/lib/env';

import {
  LOOKUP_ATTESTATION_COOKIE_NAME,
  signLookupAttestation,
} from '@/features/appointments/lookup-attestation';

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

function confirmationRequest(tenantSlug = 'pk-alpha', code = APPOINTMENT_CODE): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/${tenantSlug}/appointments/${code}`);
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

function sessionCookieValue(verifiedEmail = 'guest@example.vn'): string {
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
        issuedAt: '2026-12-01T10:00:00.000Z',
        expiresAt: '2099-01-15T10:00:00.000Z',
      },
    },
  };
  return signCustomerSessionStore(store, parseCustomerSessionSecret(SECRET));
}

function attestationCookieValue(now?: Date): string {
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
    setCookieState({ [LOOKUP_ATTESTATION_COOKIE_NAME]: attestationCookieValue() });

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
    setCookieState({ [CUSTOMER_COOKIE_NAMES.sessionMeta]: sessionCookieValue() });

    const response = await GET(confirmationRequest(), routeContext());

    expect(response.status).toBe(200);
  });

  it('resolves through a valid lookup attestation even when an unrelated Customer session cookie is present', async () => {
    mockBackendSuccess();
    setCookieState({
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: sessionCookieValue('other@example.vn'),
      [LOOKUP_ATTESTATION_COOKIE_NAME]: attestationCookieValue(),
    });

    const response = await GET(confirmationRequest(), routeContext());

    expect(response.status).toBe(200);
  });

  it('rejects an expired attestation as verification required', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    setCookieState({
      [LOOKUP_ATTESTATION_COOKIE_NAME]: attestationCookieValue(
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
      [CUSTOMER_COOKIE_NAMES.sessionMeta]: sessionCookieValue('other@example.vn'),
    });

    const mismatch = await GET(confirmationRequest(), routeContext());
    expect(mismatch.status).toBe(404);
    const mismatchBody = (await mismatch.json()) as Record<string, unknown>;

    jest.restoreAllMocks();
    setCookieState({ [CUSTOMER_COOKIE_NAMES.sessionMeta]: sessionCookieValue() });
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
});
