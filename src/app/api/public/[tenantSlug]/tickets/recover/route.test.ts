/** @jest-environment node */

import { CUSTOMER_COOKIE_NAMES, getCustomerTokenCookieNames } from '@/lib/auth/customer-session';
import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';

import { GET } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

function makeRecoverRequest(tenantSlug: string, phone: string, ip = '10.0.0.1'): Request {
  return new Request(
    `http://localhost:3000/api/public/${tenantSlug}/tickets/recover?customerPhone=${encodeURIComponent(phone)}`,
    {
      headers: { 'x-forwarded-for': ip },
    }
  );
}

describe('GET /api/public/[tenantSlug]/tickets/recover', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
    resetDefaultRateLimitStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('proxies recovery with X-Tenant-Code and strips PII from returned tickets', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              ticketCode: 'A-042',
              status: 'WAITING',
              serviceId: 'svc-1',
              serviceName: 'Khám tổng quát',
              customerName: 'Nguyễn Văn A',
              customerPhone: '0901234567',
              providerName: 'Bác sĩ Lan',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      makeRecoverRequest('clinic-sai-gon', '0901234567'),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      `${BACKEND_ORIGIN}/api/v1/public/tickets/recover?customerPhone=0901234567`,
      expect.objectContaining({
        headers: expect.objectContaining({ 'X-Tenant-Code': 'clinic-sai-gon' }),
      })
    );

    const json = (await response.json()) as {
      success: boolean;
      data: Array<Record<string, unknown>>;
    };
    expect(json.data).toHaveLength(1);
    expect(json.data[0]?.ticketCode).toBe('A-042');
    expect(json.data[0]).not.toHaveProperty('customerName');
    expect(json.data[0]).not.toHaveProperty('customerPhone');
    expect(json.data[0]).not.toHaveProperty('providerName');
  });

  it('rejects non-10-digit phone numbers before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await GET(
      makeRecoverRequest('clinic-sai-gon', '09012'),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('maps TICKET_009 to plain Vietnamese copy without raw error codes', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'TICKET_009',
          message: 'No active tickets for phone',
        }),
        { status: 404, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      makeRecoverRequest('clinic-sai-gon', '0901234567'),
      routeContext('clinic-sai-gon')
    );

    expect(response.status).toBe(404);
    const json = (await response.json()) as { errorCode: string; message: string };
    expect(json.errorCode).toBe('TICKET_009');
    expect(json.message).not.toContain('TICKET_009');
  });

  it('enforces per-phone rate limit and returns 429 with Retry-After', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    );

    // Policy allows 10 per phone in 5 minutes
    for (let i = 0; i < 10; i += 1) {
      const okRes = await GET(
        makeRecoverRequest('clinic-sai-gon', '0909999999', `10.0.0.${i + 1}`),
        routeContext('clinic-sai-gon')
      );
      expect(okRes.status).toBe(200);
    }

    const blockedRes = await GET(
      makeRecoverRequest('clinic-sai-gon', '0909999999', '10.0.0.99'),
      routeContext('clinic-sai-gon')
    );
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers.get('retry-after')).toBeTruthy();
  });

  it('forwards X-Phone-Verification-Token and tenant-scoped customer access cookie as Bearer JWT', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              ticketCode: 'A-099',
              status: 'WAITING',
              ticketAccessToken: 'NTTK.recovered.sig',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const tenantCookieName = getCustomerTokenCookieNames('clinic-sai-gon').accessToken;
    const request = new Request(
      'http://localhost:3000/api/public/clinic-sai-gon/tickets/recover?customerPhone=0901234567',
      {
        headers: {
          'x-forwarded-for': '10.0.1.5',
          'x-phone-verification-token': 'NTPV.verified.sig',
          cookie: `${tenantCookieName}=eyJhbGciOiJSUzI1NiJ9.payload.sig`,
        },
      }
    );

    const response = await GET(request, routeContext('clinic-sai-gon'));

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      `${BACKEND_ORIGIN}/api/v1/public/tickets/recover?customerPhone=0901234567`,
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Tenant-Code': 'clinic-sai-gon',
          'X-Phone-Verification-Token': 'NTPV.verified.sig',
          Authorization: 'Bearer eyJhbGciOiJSUzI1NiJ9.payload.sig',
        }),
      })
    );
    const json = (await response.json()) as { data: Array<Record<string, unknown>> };
    expect(json.data[0]?.ticketAccessToken).toBe('NTTK.recovered.sig');
  });

  it('does not forward legacy or cross-tenant customer access cookies as Authorization Bearer', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const otherTenantCookieName = getCustomerTokenCookieNames('other-clinic').accessToken;
    const request = new Request(
      'http://localhost:3000/api/public/clinic-sai-gon/tickets/recover?customerPhone=0901234567',
      {
        headers: {
          'x-forwarded-for': '10.0.1.6',
          cookie: `${CUSTOMER_COOKIE_NAMES.accessToken}=legacy.jwt.token; ${otherTenantCookieName}=other.tenant.jwt`,
        },
      }
    );

    const response = await GET(request, routeContext('clinic-sai-gon'));

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Tenant-Code']).toBe('clinic-sai-gon');
    expect(headers.Authorization).toBeUndefined();
  });

  it('forwards only the active tenant cookie when legacy and foreign cookies are also present', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const activeTenantCookieName = getCustomerTokenCookieNames('clinic-sai-gon').accessToken;
    const otherTenantCookieName = getCustomerTokenCookieNames('other-clinic').accessToken;
    const request = new Request(
      'http://localhost:3000/api/public/clinic-sai-gon/tickets/recover?customerPhone=0901234567',
      {
        headers: {
          'x-forwarded-for': '10.0.1.7',
          cookie: `${CUSTOMER_COOKIE_NAMES.accessToken}=legacy.jwt.token; ${otherTenantCookieName}=other.tenant.jwt; ${activeTenantCookieName}=active.tenant.jwt`,
        },
      }
    );

    const response = await GET(request, routeContext('clinic-sai-gon'));

    expect(response.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      `${BACKEND_ORIGIN}/api/v1/public/tickets/recover?customerPhone=0901234567`,
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Tenant-Code': 'clinic-sai-gon',
          Authorization: 'Bearer active.tenant.jwt',
        }),
      })
    );
  });
});
