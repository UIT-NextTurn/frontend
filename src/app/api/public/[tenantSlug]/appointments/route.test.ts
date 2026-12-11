/** @jest-environment node */

import { NextResponse } from 'next/server';

import {
  CUSTOMER_COOKIE_NAMES,
  upsertCustomerTenantSession,
  verifyCustomerSessionStore,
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

function mockAuthenticatedSession(verifiedEmail = 'guest@example.vn'): void {
  const config = parseCustomerSessionSecret(SECRET_V1);
  const res = NextResponse.json({ ok: true });
  upsertCustomerTenantSession(res, {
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
  });

  afterEach(() => {
    process.env = originalEnv;
    mockCookieGet.mockReset();
    resetDefaultRateLimitStore();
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

    mockAuthenticatedSession('verified@example.vn');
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
    mockAuthenticatedSession('guest@example.vn');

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
    const decoded = verifyCustomerSessionStore(
      extractCookieValue(metaCookie ?? ''),
      parseCustomerSessionSecret(SECRET_V1)
    );
    expect(decoded?.sessionsByTenant['pk-alpha']?.claimedPhone).toBe('0901234567');
  });

  it('forwards requestedProviderId when explicit and surfaces APPT_017 without exposing internal code', async () => {
    mockAuthenticatedSession('guest@example.vn');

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

    mockAuthenticatedSession('guest@example.vn');
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));
    const netErr = await POST(makeCreateRequest(validPayload), routeContext());
    expect(netErr.status).toBe(503);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>502</html>', { status: 502 }));
    const badUpstream = await POST(makeCreateRequest(validPayload), routeContext());
    expect(badUpstream.status).toBe(502);
  });
});
