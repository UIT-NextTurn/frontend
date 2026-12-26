/** @jest-environment node */

import type { CustomerTenantSession } from '@/lib/auth/customer-session';

import {
  type BackendAppointment,
  fetchAppointmentByCodeAndPhone,
  sessionMatchesAppointment,
  toPublicAppointment,
} from './appointment-lookup-service';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

const backendAppointment: BackendAppointment = {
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

function buildSession(overrides: Partial<CustomerTenantSession> = {}): CustomerTenantSession {
  return {
    v: 1,
    userId: 'user-1',
    tenantCode: 'pk-alpha',
    ledgerScope: 'scope-1',
    verifiedEmail: 'guest@example.vn',
    claimedPhone: '0912345678',
    source: 'otp',
    issuedAt: Math.floor(Date.parse('2026-12-01T10:00:00.000Z') / 1000),
    expiresAt: Math.floor(Date.parse('2027-01-15T10:00:00.000Z') / 1000),
    ...overrides,
  };
}

describe('appointment lookup service', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('requests the public lookup with server-side tenant header and no browser credentials', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: backendAppointment }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const result = await fetchAppointmentByCodeAndPhone({
      tenantCode: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });

    expect(result).toEqual({ ok: true, appointment: backendAppointment });

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      `${BACKEND_ORIGIN}/api/v1/public/appointments/lookup?appointmentCode=APT-20261211-0007&customerPhone=0912345678`
    );
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(init?.credentials).toBe('omit');
    const headers = new Headers(init?.headers);
    expect(headers.get('x-tenant-code')).toBe('pk-alpha');
    expect(headers.get('cookie')).toBeNull();
    expect(headers.get('authorization')).toBeNull();
  });

  it('maps a backend 404 to a generic not-found outcome', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 404 }));

    const result = await fetchAppointmentByCodeAndPhone({
      tenantCode: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });

    expect(result).toEqual({ ok: false, kind: 'not_found' });
  });

  it('preserves upstream failure details for dynamic rate-limit copy', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, errorCode: 'SYS_001' }), {
        status: 429,
        headers: { 'retry-after': '12' },
      })
    );

    const result = await fetchAppointmentByCodeAndPhone({
      tenantCode: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });

    expect(result).toEqual({
      ok: false,
      kind: 'upstream',
      upstreamStatus: 429,
      payload: { success: false, errorCode: 'SYS_001' },
      retryAfterHeader: '12',
    });
  });

  it('rejects malformed success payloads and network failures', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: {} }), { status: 200 })
      );

    const invalid = await fetchAppointmentByCodeAndPhone({
      tenantCode: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });
    expect(invalid).toEqual({ ok: false, kind: 'invalid_response' });

    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('socket hang up'));
    const unavailable = await fetchAppointmentByCodeAndPhone({
      tenantCode: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });
    expect(unavailable).toEqual({ ok: false, kind: 'unavailable' });
  });

  it('projects only customer-safe confirmation fields', () => {
    const projection = toPublicAppointment(backendAppointment);

    expect(projection).toEqual({
      appointmentCode: 'APT-20261211-0007',
      status: 'CONFIRMED',
      tenantName: 'Phòng khám Alpha',
      serviceId: 'svc-1',
      serviceName: 'Khám tổng quát',
      workDate: '2026-01-12',
      slotStart: '08:15',
      slotEnd: '08:45',
      requestedProviderId: 'staff-lan',
      requestedProviderName: 'BS. Nguyễn Thị Lan',
      customerPhoneMasked: '**** 5678',
      hasCustomerEmail: true,
      canModify: true,
      checkInWindow: { opensAt: '08:00', closesAt: '08:25' },
    });

    const serialized = JSON.stringify(projection);
    expect(serialized).not.toContain('appointment-uuid-1');
    expect(serialized).not.toContain('qr-secret-token');
    expect(serialized).not.toContain('guest@example.vn');
    expect(serialized).not.toContain('0912345678');
    expect(serialized).not.toContain('Nguyễn An');
  });

  it('omits the appointed Service Point unless requestedProviderId is present', () => {
    const projection = toPublicAppointment({
      ...backendAppointment,
      requestedProviderId: null,
      requestedProviderName: 'BS. Nguyễn Thị Lan',
      customerEmail: null,
      canModify: undefined,
    });

    expect(projection.requestedProviderName).toBeUndefined();
    expect(projection.requestedProviderId).toBeUndefined();
    expect(projection.hasCustomerEmail).toBe(false);
    expect(projection.canModify).toBe(false);
  });

  it('enforces session contact ownership for email-backed Appointments', () => {
    expect(sessionMatchesAppointment(backendAppointment, buildSession())).toBe(true);
    expect(
      sessionMatchesAppointment(
        backendAppointment,
        buildSession({ verifiedEmail: 'other@example.vn' })
      )
    ).toBe(false);
    expect(
      sessionMatchesAppointment(backendAppointment, buildSession({ claimedPhone: '0900000000' }))
    ).toBe(false);
    expect(
      sessionMatchesAppointment(
        backendAppointment,
        buildSession({ verifiedEmail: 'other@example.vn', claimedPhone: undefined })
      )
    ).toBe(false);
  });

  it('preserves trimmed customerName when present in backend response', () => {
    const projection = toPublicAppointment({
      ...backendAppointment,
      customerName: '  Nguyễn Văn An  ',
    });

    expect(projection.customerName).toBe('Nguyễn Văn An');
  });

  it('requires code-and-phone proof instead of session ownership for legacy email-less Appointments', () => {
    const legacyAppointment = {
      ...backendAppointment,
      customerEmail: null,
    };

    expect(
      sessionMatchesAppointment(legacyAppointment, buildSession({ claimedPhone: undefined }))
    ).toBe(false);
    expect(
      sessionMatchesAppointment(legacyAppointment, buildSession({ claimedPhone: '0900000000' }))
    ).toBe(false);
  });
});
