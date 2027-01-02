/** @jest-environment node */

import { NextRequest } from 'next/server';

import { resetWidgetConfigCache } from '@/lib/widget/widget-config';

import { proxy } from './proxy';

describe('src/proxy.ts', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      NEXTTURN_BACKEND_URL: 'https://backend.internal:8080',
    };
    delete process.env.WIDGET_TENANTS_CONFIG;
    resetWidgetConfigCache();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetWidgetConfigCache();
    jest.restoreAllMocks();
  });

  function mockWidgetConfigFetch(
    originsByTenant: Readonly<Record<string, string[]>> = {
      'pk-alpha': ['https://portal.business.vn', 'https://app.business.vn:8443'],
    }
  ) {
    return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const match = /\/api\/v1\/public\/tenants\/([^/]+)\/widget-config$/.exec(url);
      if (!match?.[1]) {
        return new Response('unexpected', { status: 500 });
      }
      const tenantCode = decodeURIComponent(match[1]);
      if (!Object.hasOwn(originsByTenant, tenantCode)) {
        return new Response(JSON.stringify({ success: false }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantCode,
            configured: true,
            widgetApiKey: `nt_pub_${tenantCode}`,
            hasSecret: true,
            allowedOrigins: originsByTenant[tenantCode],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });
  }

  it('sets Content-Security-Policy frame-ancestors on /<tenantSlug>/widget from DB-backed widget-config without WIDGET_TENANTS_CONFIG', async () => {
    const fetchSpy = mockWidgetConfigFetch();
    const request = new NextRequest('https://nextturn.example/pk-alpha/widget', {
      headers: {
        referer: 'https://portal.business.vn/booking',
      },
    });

    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://backend.internal:8080/api/v1/public/tenants/pk-alpha/widget-config',
      expect.objectContaining({ method: 'GET', cache: 'no-store' })
    );

    // Second request within TTL hits cache
    const second = await proxy(
      new NextRequest('https://nextturn.example/pk-alpha/widget', {
        headers: { referer: 'https://portal.business.vn/booking' },
      })
    );
    expect(second.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('sets restrictive frame-ancestors self when Tenant is unconfigured and allows direct loads without Referer', async () => {
    mockWidgetConfigFetch();
    const request = new NextRequest('https://nextturn.example/pk-unconfigured/widget');

    const response = await proxy(request);

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'");
  });

  it('rejects untrusted host origins on /<tenantSlug>/widget with 403 WIDGET_ORIGIN_UNTRUSTED', async () => {
    mockWidgetConfigFetch();
    const untrustedRefererReq = new NextRequest('https://nextturn.example/pk-alpha/widget', {
      headers: {
        referer: 'https://evil.example/frame.html',
      },
    });

    const res1 = await proxy(untrustedRefererReq);
    expect(res1.status).toBe(403);
    expect(res1.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );
    const body1 = await res1.json();
    expect(body1).toMatchObject({
      success: false,
      errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
    });

    const untrustedOriginReq = new NextRequest('https://nextturn.example/pk-alpha/widget', {
      headers: {
        origin: 'https://evil.example',
      },
    });

    const res2 = await proxy(untrustedOriginReq);
    expect(res2.status).toBe(403);
    const body2 = await res2.json();
    expect(body2.errorCode).toBe('WIDGET_ORIGIN_UNTRUSTED');

    const malformedRefererReq = new NextRequest('https://nextturn.example/pk-alpha/widget', {
      headers: {
        referer: 'not-a-valid-url',
      },
    });
    expect((await proxy(malformedRefererReq)).status).toBe(403);
  });

  it('honors x-forwarded-host/proto for same-origin loads and passes non-widget routes through', async () => {
    mockWidgetConfigFetch();
    const forwardedReq = new NextRequest('http://127.0.0.1:3000/pk-alpha/widget', {
      headers: {
        'x-forwarded-host': 'nextturn.example',
        'x-forwarded-proto': 'https',
        origin: 'https://nextturn.example',
        referer: 'https://nextturn.example/pk-alpha',
      },
    });

    const res = await proxy(forwardedReq);
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );

    const nonWidgetReq = new NextRequest('https://nextturn.example/pk-alpha/book');
    const nonWidgetRes = await proxy(nonWidgetReq);
    expect(nonWidgetRes.status).toBe(200);
    expect(nonWidgetRes.headers.get('Content-Security-Policy')).toBeNull();
  });

  it('allows same-origin HTTPS widget loads with Host and X-Forwarded-Proto when X-Forwarded-Host is omitted and still rejects untrusted origins', async () => {
    mockWidgetConfigFetch();
    const sameOriginReq = new NextRequest('http://127.0.0.1:3000/pk-alpha/widget', {
      headers: {
        host: 'app.example.com',
        'x-forwarded-proto': 'https',
        origin: 'https://app.example.com',
        referer: 'https://app.example.com/pk-alpha',
      },
    });

    const sameOriginRes = await proxy(sameOriginReq);
    expect(sameOriginRes.status).toBe(200);
    expect(sameOriginRes.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );

    const untrustedReq = new NextRequest('http://127.0.0.1:3000/pk-alpha/widget', {
      headers: {
        host: 'app.example.com',
        'x-forwarded-proto': 'https',
        origin: 'https://evil.example',
      },
    });

    const untrustedRes = await proxy(untrustedReq);
    expect(untrustedRes.status).toBe(403);
    expect(await untrustedRes.json()).toMatchObject({
      success: false,
      errorCode: 'WIDGET_ORIGIN_UNTRUSTED',
    });
  });

  it('emits frame-ancestors CSP on /<tenantSlug>/appointments/[appointmentCode] and allows normal top-level web loads while blocking untrusted iframe embedding', async () => {
    mockWidgetConfigFetch();
    const inIframeReq = new NextRequest(
      'https://nextturn.example/pk-alpha/appointments/APT-20261220-0001?presentation=widget',
      {
        headers: {
          referer: 'https://portal.business.vn/booking',
          'sec-fetch-dest': 'iframe',
        },
      }
    );
    const inIframeRes = await proxy(inIframeReq);
    expect(inIframeRes.status).toBe(200);
    expect(inIframeRes.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );

    const evilIframeReq = new NextRequest(
      'https://nextturn.example/pk-alpha/appointments/APT-20261220-0001?presentation=widget',
      {
        headers: {
          referer: 'https://evil.example/frame.html',
          'sec-fetch-dest': 'iframe',
        },
      }
    );
    const evilIframeRes = await proxy(evilIframeReq);
    expect(evilIframeRes.status).toBe(403);
    expect(evilIframeRes.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );

    const webEmailLinkReq = new NextRequest(
      'https://nextturn.example/pk-alpha/appointments/APT-20261220-0001',
      {
        headers: {
          referer: 'https://mail.google.com/',
          'sec-fetch-dest': 'document',
        },
      }
    );
    const webEmailLinkRes = await proxy(webEmailLinkReq);
    expect(webEmailLinkRes.status).toBe(200);
    expect(webEmailLinkRes.headers.get('Content-Security-Policy')).toBe(
      "frame-ancestors 'self' https://portal.business.vn https://app.business.vn:8443"
    );
  });

  it('permits explicitly registered http://localhost[:port] origins in NODE_ENV=production', async () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = 'production';
    try {
      mockWidgetConfigFetch({
        'pk-local': ['http://localhost:4000'],
      });
      const allowedReq = new NextRequest('https://nextturn.example/pk-local/widget', {
        headers: {
          referer: 'http://localhost:4000/embed',
        },
      });
      const allowedRes = await proxy(allowedReq);
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers.get('Content-Security-Policy')).toBe(
        "frame-ancestors 'self' http://localhost:4000"
      );

      const deniedReq = new NextRequest('https://nextturn.example/pk-local/widget', {
        headers: {
          referer: 'http://localhost:9999/embed',
        },
      });
      const deniedRes = await proxy(deniedReq);
      expect(deniedRes.status).toBe(403);
    } finally {
      env.NODE_ENV = originalNodeEnv;
    }
  });

  describe('protected portal session refresh', () => {
    const tenantSessionMeta = encodeURIComponent(
      JSON.stringify({
        userId: 'u-1',
        email: 'admin@pk-alpha.vn',
        fullName: 'Nguyễn Văn An',
        primaryRole: 'TENANT_ADMIN',
        roles: ['TENANT_ADMIN'],
        tenantCode: 'pk-alpha',
      })
    );

    const superadminSessionMeta = encodeURIComponent(
      JSON.stringify({
        userId: 'sa-1',
        email: 'sa@nextturn.vn',
        fullName: 'Quản trị nền tảng',
        primaryRole: 'SUPERADMIN',
        roles: ['SUPERADMIN'],
        tenantCode: null,
      })
    );

    function findSetCookie(setCookies: string[], name: string): string | undefined {
      return setCookies.find((header) => header.startsWith(`${name}=`));
    }

    beforeEach(() => {
      process.env.NEXTTURN_BACKEND_URL = 'http://backend.internal:8080';
    });

    it.each([
      {
        path: '/pk-alpha/tenant/staff',
        role: 'TENANT_ADMIN',
        tenantCode: 'pk-alpha',
        meta: tenantSessionMeta,
      },
      {
        path: '/pk-alpha/counter',
        role: 'COUNTER_STAFF',
        tenantCode: 'pk-alpha',
        meta: tenantSessionMeta,
      },
      {
        path: '/admin/tenants',
        role: 'SUPERADMIN',
        tenantCode: null,
        meta: superadminSessionMeta,
      },
    ])(
      'refreshes missing nt_access_token on $path, injects updated cookies into forwarded headers, and sets httpOnly cookies',
      async ({ path, role, tenantCode, meta }) => {
        const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                accessToken: 'fresh-access-jwt',
                refreshToken: 'fresh-refresh-jwt',
                expiresIn: 300,
                refreshExpiresIn: 1800,
                userId: 'u-1',
                email: 'staff@nextturn.vn',
                fullName: 'Nhân sự',
                roles: [role],
                primaryRole: role,
                tenantCode,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        );

        const request = new NextRequest(`https://nextturn.example${path}`, {
          headers: {
            cookie: `nt_refresh_token=valid-refresh-jwt; nt_session_meta=${meta}; other=keep`,
          },
        });

        const response = await proxy(request);

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(fetchSpy).toHaveBeenCalledWith(
          'http://backend.internal:8080/api/v1/auth/refresh',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ refreshToken: 'valid-refresh-jwt' }),
          })
        );
        expect(response.status).toBe(200);

        const forwardedCookie = response.headers.get('x-middleware-request-cookie') ?? '';
        expect(forwardedCookie).toContain('nt_access_token=fresh-access-jwt');
        expect(forwardedCookie).toContain('nt_refresh_token=fresh-refresh-jwt');
        expect(forwardedCookie).toContain('nt_session_meta=');
        expect(forwardedCookie).toContain('other=keep');
        expect(response.headers.get('x-middleware-request-x-nt-pathname')).toBe(path);

        const setCookies = response.headers.getSetCookie();
        expect(findSetCookie(setCookies, 'nt_access_token')).toContain('fresh-access-jwt');
        expect(findSetCookie(setCookies, 'nt_access_token')).toContain('HttpOnly');
        expect(findSetCookie(setCookies, 'nt_access_token')?.toLowerCase()).toContain(
          'samesite=lax'
        );
        expect(findSetCookie(setCookies, 'nt_refresh_token')).toContain('fresh-refresh-jwt');
        expect(findSetCookie(setCookies, 'nt_session_meta')).toContain('Max-Age=1800');
      }
    );

    it('clears cookies and redirects to /login on 401/403 for tenant portal and /admin/login for admin portal', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ success: false, errorCode: 'AUTH_008' }), {
            status: 401,
            headers: { 'content-type': 'application/json' },
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ success: false, errorCode: 'AUTH_004' }), {
            status: 403,
            headers: { 'content-type': 'application/json' },
          })
        );

      const tenantReq = new NextRequest('https://nextturn.example/pk-alpha/tenant', {
        headers: {
          cookie: `nt_refresh_token=revoked-1; nt_session_meta=${tenantSessionMeta}`,
        },
      });
      const tenantRes = await proxy(tenantReq);
      expect(tenantRes.status).toBe(307);
      expect(tenantRes.headers.get('location')).toBe(
        'https://nextturn.example/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Ftenant'
      );
      expect(findSetCookie(tenantRes.headers.getSetCookie(), 'nt_access_token')).toContain(
        'Max-Age=0'
      );
      expect(findSetCookie(tenantRes.headers.getSetCookie(), 'nt_refresh_token')).toContain(
        'Max-Age=0'
      );
      expect(findSetCookie(tenantRes.headers.getSetCookie(), 'nt_session_meta')).toContain(
        'Max-Age=0'
      );

      const adminReq = new NextRequest('https://nextturn.example/admin/quotas', {
        headers: {
          cookie: `nt_refresh_token=revoked-2; nt_session_meta=${superadminSessionMeta}`,
        },
      });
      const adminRes = await proxy(adminReq);
      expect(adminRes.status).toBe(307);
      expect(adminRes.headers.get('location')).toBe(
        'https://nextturn.example/admin/login?reason=expired&next=%2Fadmin%2Fquotas'
      );
      expect(findSetCookie(adminRes.headers.getSetCookie(), 'nt_refresh_token')).toContain(
        'Max-Age=0'
      );
    });

    it('preserves cookies on transient 503 or network errors without clearing or redirecting', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ success: false, errorCode: 'AUTH_011' }), {
            status: 503,
            headers: { 'content-type': 'application/json' },
          })
        )
        .mockRejectedValueOnce(new TypeError('network down'));

      const res503 = await proxy(
        new NextRequest('https://nextturn.example/pk-alpha/tenant', {
          headers: {
            cookie: `nt_refresh_token=valid-refresh-503; nt_session_meta=${tenantSessionMeta}`,
          },
        })
      );
      expect(res503.status).toBe(200);
      expect(res503.headers.getSetCookie()).toHaveLength(0);

      const resNetwork = await proxy(
        new NextRequest('https://nextturn.example/admin', {
          headers: {
            cookie: `nt_refresh_token=valid-refresh-net; nt_session_meta=${superadminSessionMeta}`,
          },
        })
      );
      expect(resNetwork.status).toBe(200);
      expect(resNetwork.headers.getSetCookie()).toHaveLength(0);
    });

    it('does not refresh or redirect on /admin/login', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await proxy(
        new NextRequest('https://nextturn.example/admin/login', {
          headers: {
            cookie: `nt_refresh_token=stale-refresh; nt_session_meta=${superadminSessionMeta}`,
          },
        })
      );

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(response.status).toBe(200);
    });

    it('deduplicates concurrent portal requests sharing one refresh token into a single backend refresh', async () => {
      let resolveRefresh: ((value: Response) => void) | undefined;
      const pendingFetch = new Promise<Response>((resolve) => {
        resolveRefresh = resolve;
      });
      const fetchSpy = jest.spyOn(global, 'fetch').mockReturnValueOnce(pendingFetch);

      const req1 = new NextRequest('https://nextturn.example/pk-alpha/tenant', {
        headers: {
          cookie: `nt_refresh_token=shared-refresh-token; nt_session_meta=${tenantSessionMeta}`,
        },
      });
      const req2 = new NextRequest('https://nextturn.example/pk-alpha/tenant/staff', {
        headers: {
          cookie: `nt_refresh_token=shared-refresh-token; nt_session_meta=${tenantSessionMeta}`,
        },
      });

      const promise1 = proxy(req1);
      const promise2 = proxy(req2);

      resolveRefresh?.(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: 'dedup-access-jwt',
              refreshToken: 'dedup-refresh-jwt',
              expiresIn: 300,
              refreshExpiresIn: 1800,
              userId: 'u-1',
              email: 'admin@pk-alpha.vn',
              fullName: 'Nguyễn Văn An',
              roles: ['TENANT_ADMIN'],
              primaryRole: 'TENANT_ADMIN',
              tenantCode: 'pk-alpha',
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

      const [res1, res2] = await Promise.all([promise1, promise2]);

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(res1.status).toBe(200);
      expect(res2.status).toBe(200);
      expect(findSetCookie(res1.headers.getSetCookie(), 'nt_access_token')).toContain(
        'dedup-access-jwt'
      );
      expect(findSetCookie(res2.headers.getSetCookie(), 'nt_access_token')).toContain(
        'dedup-access-jwt'
      );
    });
  });
});
