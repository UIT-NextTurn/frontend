/** @jest-environment node */

import { NextResponse } from 'next/server';

import { CUSTOMER_COOKIE_NAMES, upsertCustomerTenantSession } from '@/lib/auth/customer-session';
import { parseCustomerSessionSecret } from '@/lib/env';
import {
  resetWidgetRevokedSessionStore,
  revokeWidgetSession,
  signWidgetSessionToken,
  WIDGET_SESSION_COOKIE_NAME,
  WIDGET_SESSION_HEADER_NAME,
} from '@/lib/widget/widget-session';

import {
  authorizeAppointmentMutation,
  buildAppointmentLookupFailureResponse,
  buildVerificationRequiredResponse,
  collectFieldErrors,
  readServerLookupCredentials,
} from './appointment-bff';
import type { BackendAppointment } from './appointment-lookup-service';
import {
  getLookupAttestationCookieName,
  signLookupAttestation,
  type LookupAttestation,
} from './lookup-attestation';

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
      widgetSession: null,
      widgetExpired: false,
    });
  });

  it('requires code-and-phone proof on legacy email-less Appointments when a session cookie is present', async () => {
    const legacyAppointment: BackendAppointment = {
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
      customerEmail: null,
      status: 'CONFIRMED',
      canModify: true,
    };
    const emailOnlySession = {
      v: 1 as const,
      userId: 'user-1',
      tenantCode: 'pk-alpha',
      ledgerScope: 'scope-1',
      verifiedEmail: 'email-only@example.vn',
      source: 'otp' as const,
      issuedAt: Math.floor(Date.parse('2026-12-01T10:00:00.000Z') / 1000),
      expiresAt: Math.floor(Date.parse('2099-01-15T10:00:00.000Z') / 1000),
    };

    const withoutProof = await authorizeAppointmentMutation({
      tenantCode: 'pk-alpha',
      appointment: legacyAppointment,
      session: emailOnlySession,
    });
    expect(withoutProof.ok).toBe(false);

    const attestation: LookupAttestation = {
      v: 1,
      tenantCode: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
      issuedAt: Math.floor(Date.parse('2026-12-01T10:00:00.000Z') / 1000),
      expiresAt: Math.floor(Date.parse('2099-01-15T10:00:00.000Z') / 1000),
    };
    const withAttestation = await authorizeAppointmentMutation({
      tenantCode: 'pk-alpha',
      appointment: legacyAppointment,
      session: emailOnlySession,
      attestation,
    });
    expect(withAttestation).toEqual({ ok: true, assertionToConsume: null });
  });

  it('isolates cross-Tenant nt_widget_session cookies and only sets widgetExpired when no web/guest proof exists or explicit header fails', async () => {
    const secret = 'v1:11111111111111111111111111111111';
    process.env.CUSTOMER_SESSION_SECRET = secret;
    resetWidgetRevokedSessionStore();
    const config = parseCustomerSessionSecret(secret);

    const seedRes = NextResponse.json({ ok: true });
    await upsertCustomerTenantSession(seedRes, {
      tenantCode: 'pk-beta',
      userId: 'user-beta-1',
      verifiedEmail: 'beta@example.vn',
      claimedPhone: '0912345678',
      accessToken: 'eyJ.beta.token',
      secretConfig: config,
    });
    const metaHeader =
      seedRes.headers
        .getSetCookie()
        .find((item) => item.startsWith(`${CUSTOMER_COOKIE_NAMES.sessionMeta}=`)) ?? '';
    const eqIndex = metaHeader.indexOf('=');
    const semiIndex = metaHeader.indexOf(';');
    const rawBetaMeta = decodeURIComponent(
      semiIndex >= 0 ? metaHeader.slice(eqIndex + 1, semiIndex) : metaHeader.slice(eqIndex + 1)
    );

    const attestation = await signLookupAttestation(
      {
        tenantCode: 'pk-beta',
        appointmentCode: 'APT-20261211-0007',
        customerPhone: '0912345678',
      },
      config
    );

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

    const { token: expiredBetaToken, session: expiredBetaSession } = await signWidgetSessionToken(
      {
        tenantCode: 'pk-beta',
        userId: 'usr-b',
        externalMemberId: 'MEM-B',
        fullName: 'Khach Beta',
        email: 'beta@example.com',
        phoneNumber: '',
        originDomain: 'https://portal.business.vn',
        nowSec: 1_000,
      },
      config
    );
    revokeWidgetSession(expiredBetaSession.sessionId, expiredBetaSession.expiresAt);

    // 1. Tenant A widget cookie on Tenant B request -> ignored (widgetExpired: false)
    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: alphaToken } : undefined
    );
    const crossTenantRes = await readServerLookupCredentials(
      'pk-beta',
      'APT-20261211-0007',
      new Request('http://localhost:3000/api/public/pk-beta/appointments/APT-20261211-0007')
    );
    expect(crossTenantRes.widgetSession).toBeNull();
    expect(crossTenantRes.widgetExpired).toBe(false);

    // 2. Expired same-Tenant widget cookie + valid web OTP -> web OTP wins (widgetExpired: false)
    mockCookieGet.mockImplementation((name: string) => {
      if (name === WIDGET_SESSION_COOKIE_NAME) return { name, value: expiredBetaToken };
      if (name === CUSTOMER_COOKIE_NAMES.sessionMeta) return { name, value: rawBetaMeta };
      return undefined;
    });
    const staleCookieWithOtp = await readServerLookupCredentials(
      'pk-beta',
      'APT-20261211-0007',
      new Request('http://localhost:3000/api/public/pk-beta/appointments/APT-20261211-0007')
    );
    expect(staleCookieWithOtp.widgetExpired).toBe(false);
    expect(staleCookieWithOtp.session?.verifiedEmail).toBe('beta@example.vn');

    // 3. Expired same-Tenant widget cookie + attestation OR explicitCustomerPhone -> widgetExpired: false
    mockCookieGet.mockImplementation((name: string) => {
      if (name === WIDGET_SESSION_COOKIE_NAME) return { name, value: expiredBetaToken };
      if (name === getLookupAttestationCookieName('pk-beta')) {
        return { name, value: attestation };
      }
      return undefined;
    });
    const staleCookieWithAttestation = await readServerLookupCredentials(
      'pk-beta',
      'APT-20261211-0007',
      new Request('http://localhost:3000/api/public/pk-beta/appointments/APT-20261211-0007')
    );
    expect(staleCookieWithAttestation.widgetExpired).toBe(false);
    expect(staleCookieWithAttestation.attestation?.customerPhone).toBe('0912345678');

    mockCookieGet.mockImplementation((name: string) =>
      name === WIDGET_SESSION_COOKIE_NAME ? { name, value: expiredBetaToken } : undefined
    );
    const staleCookieWithExplicitPhone = await readServerLookupCredentials(
      'pk-beta',
      'APT-20261211-0007',
      new Request('http://localhost:3000/api/public/pk-beta/appointments/APT-20261211-0007/qr'),
      '0912345678'
    );
    expect(staleCookieWithExplicitPhone.widgetExpired).toBe(false);

    // 4. Expired same-Tenant widget cookie with NO web/guest proof -> widgetExpired: true
    const staleCookieAlone = await readServerLookupCredentials(
      'pk-beta',
      'APT-20261211-0007',
      new Request('http://localhost:3000/api/public/pk-beta/appointments/APT-20261211-0007')
    );
    expect(staleCookieAlone.widgetExpired).toBe(true);

    // 5. Explicit X-NextTurn-Widget-Session header failure -> ALWAYS widgetExpired: true
    mockCookieGet.mockImplementation((name: string) => {
      if (name === CUSTOMER_COOKIE_NAMES.sessionMeta) return { name, value: rawBetaMeta };
      if (name === getLookupAttestationCookieName('pk-beta')) {
        return { name, value: attestation };
      }
      return undefined;
    });
    const failedHeader = await readServerLookupCredentials(
      'pk-beta',
      'APT-20261211-0007',
      new Request('http://localhost:3000/api/public/pk-beta/appointments/APT-20261211-0007', {
        headers: { [WIDGET_SESSION_HEADER_NAME]: expiredBetaToken },
      }),
      '0912345678'
    );
    expect(failedHeader.widgetExpired).toBe(true);
    expect(failedHeader.session).toBeNull();
    resetWidgetRevokedSessionStore();
  });
});
