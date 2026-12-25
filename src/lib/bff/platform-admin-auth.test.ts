/** @jest-environment node */

import {
  buildPlatformAdminProxyErrorResponse,
  buildPlatformAdminSuccessResponse,
  proxyPlatformAdminBackend,
  requirePlatformAdminBff,
} from './platform-admin-auth';

const mockCookieGet = jest.fn();
const mockCookieSet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
    set: mockCookieSet,
  })),
}));

const auth = {
  backendUrl: 'http://backend.internal:8080',
  accessToken: 'sa-jwt-token',
};

describe('platform-admin-auth proxy helpers', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('proxyPlatformAdminBackend', () => {
    it('proxies GET 200 with no-store, omit credentials, Bearer token, and query params', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { totalTenants: 3 } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      );

      const result = await proxyPlatformAdminBackend({
        auth,
        method: 'GET',
        path: '/api/v1/central/dashboard/overview',
        query: { days: '30', empty: '', omitted: undefined },
      });

      expect(fetchSpy).toHaveBeenCalledWith(
        'http://backend.internal:8080/api/v1/central/dashboard/overview?days=30',
        {
          method: 'GET',
          cache: 'no-store',
          credentials: 'omit',
          headers: {
            Accept: 'application/json',
            Authorization: 'Bearer sa-jwt-token',
          },
        }
      );
      expect(result).toEqual({
        ok: true,
        status: 200,
        payload: { success: true, data: { totalTenants: 3 } },
      });
    });

    it('proxies POST 201 with JSON Content-Type and serialized body', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { id: 't-2' } }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        })
      );

      const result = await proxyPlatformAdminBackend({
        auth,
        method: 'POST',
        path: '/api/v1/central/tenants',
        body: { tenantCode: 'pk-beta' },
      });

      expect(fetchSpy).toHaveBeenCalledWith('http://backend.internal:8080/api/v1/central/tenants', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: 'Bearer sa-jwt-token',
        },
        body: JSON.stringify({ tenantCode: 'pk-beta' }),
      });
      expect(result).toEqual({
        ok: true,
        status: 201,
        payload: { success: true, data: { id: 't-2' } },
      });
    });

    it('handles HTTP 204 explicitly with noContent: true without parsing JSON', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response(null, { status: 204 }));

      const result = await proxyPlatformAdminBackend({
        auth,
        method: 'DELETE',
        path: '/api/v1/central/tenants/t-1',
      });

      expect(result).toEqual({
        ok: true,
        status: 204,
        payload: null,
        noContent: true,
      });
    });

    it('returns networkError: true with status 503 when fetch rejects', async () => {
      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));

      const result = await proxyPlatformAdminBackend({
        auth,
        method: 'GET',
        path: '/api/v1/central/dashboard/overview',
      });

      expect(result).toEqual({
        ok: false,
        status: 503,
        payload: null,
        retryAfterHeader: null,
        networkError: true,
      });
    });

    it('returns invalidJson: true preserving upstream status when body is not valid JSON', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response('<html>503 Service Unavailable</html>', { status: 503 })
        );

      const result = await proxyPlatformAdminBackend({
        auth,
        method: 'GET',
        path: '/api/v1/central/dashboard/overview',
      });

      expect(result).toEqual({
        ok: false,
        status: 503,
        payload: null,
        retryAfterHeader: null,
        invalidJson: true,
      });
    });

    it('preserves upstream error status, payload, and retry-after header', async () => {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'SYS_001' }), {
          status: 429,
          headers: { 'retry-after': '45' },
        })
      );

      const result = await proxyPlatformAdminBackend({
        auth,
        method: 'POST',
        path: '/api/v1/central/tenants/t-1/activate',
      });

      expect(result).toEqual({
        ok: false,
        status: 429,
        payload: { success: false, errorCode: 'SYS_001' },
        retryAfterHeader: '45',
      });
    });
  });

  describe('buildPlatformAdminProxyErrorResponse', () => {
    it('maps network errors to 503 SYS_001 with caller message', async () => {
      const response = buildPlatformAdminProxyErrorResponse(
        {
          ok: false,
          status: 503,
          payload: null,
          retryAfterHeader: null,
          networkError: true,
        },
        {
          networkErrorMessage: 'Không thể kết nối.',
          invalidJsonMessage: 'Phản hồi không hợp lệ.',
        }
      );

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        success: false,
        errorCode: 'SYS_001',
        message: 'Không thể kết nối.',
      });
    });

    it('maps invalid JSON to 503 when upstream status is 503 and 502 otherwise', async () => {
      const res503 = buildPlatformAdminProxyErrorResponse(
        {
          ok: false,
          status: 503,
          payload: null,
          retryAfterHeader: null,
          invalidJson: true,
        },
        {
          networkErrorMessage: 'Mất kết nối.',
          invalidJsonMessage: 'Phản hồi không hợp lệ.',
        }
      );
      expect(res503.status).toBe(503);
      expect(await res503.json()).toEqual({
        success: false,
        errorCode: 'SYS_001',
        message: 'Phản hồi không hợp lệ.',
      });

      const res502 = buildPlatformAdminProxyErrorResponse(
        {
          ok: false,
          status: 500,
          payload: null,
          retryAfterHeader: null,
          invalidJson: true,
        },
        {
          networkErrorMessage: 'Mất kết nối.',
          invalidJsonMessage: 'Phản hồi không hợp lệ.',
        }
      );
      expect(res502.status).toBe(502);
      expect(await res502.json()).toEqual({
        success: false,
        errorCode: 'SYS_001',
        message: 'Phản hồi không hợp lệ.',
      });
    });

    it('applies domain error-code overrides (TENANT_010, TENANT_016, TENANT_019) and optional extra payload', async () => {
      const response = buildPlatformAdminProxyErrorResponse(
        {
          ok: false,
          status: 409,
          payload: { success: false, errorCode: 'TENANT_010' },
          retryAfterHeader: null,
        },
        {
          networkErrorMessage: 'Mất kết nối.',
          invalidJsonMessage: 'Phản hồi không hợp lệ.',
          domainErrorOverrides: {
            TENANT_010: {
              status: 409,
              message: 'Mã cơ sở đã tồn tại.',
              extra: { data: { tenantCode: 'Mã cơ sở đã tồn tại.' } },
            },
          },
        }
      );

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        success: false,
        errorCode: 'TENANT_010',
        message: 'Mã cơ sở đã tồn tại.',
        data: { tenantCode: 'Mã cơ sở đã tồn tại.' },
      });
    });

    it('falls back to buildMappedBackendErrorResponse preserving Retry-After header', async () => {
      const response = buildPlatformAdminProxyErrorResponse(
        {
          ok: false,
          status: 429,
          payload: { success: false, errorCode: 'SYS_001' },
          retryAfterHeader: '30',
        },
        {
          networkErrorMessage: 'Mất kết nối.',
          invalidJsonMessage: 'Phản hồi không hợp lệ.',
          domainErrorOverrides: {
            TENANT_019: { status: 409, message: 'Đã được xử lý.' },
          },
        }
      );

      expect(response.status).toBe(429);
      expect(response.headers.get('Retry-After')).toBe('30');
      const body = (await response.json()) as {
        success: boolean;
        errorCode: string;
        message: string;
      };
      expect(body.success).toBe(false);
      expect(body.errorCode).toBe('SYS_001');
      expect(body.message).toContain('30 giây');
    });
  });

  describe('buildPlatformAdminSuccessResponse', () => {
    it('unwraps backend success envelope and sets Cache-Control: no-store', async () => {
      const response = buildPlatformAdminSuccessResponse({
        success: true,
        data: { id: 't-1', status: 'ACTIVE' },
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({
        success: true,
        data: { id: 't-1', status: 'ACTIVE' },
      });
    });

    it('supports custom status 201 and raw or null payloads with Cache-Control: no-store', async () => {
      const created = buildPlatformAdminSuccessResponse({ id: 't-2' }, 201);
      expect(created.status).toBe(201);
      expect(created.headers.get('Cache-Control')).toBe('no-store');
      expect(await created.json()).toEqual({
        success: true,
        data: { id: 't-2' },
      });

      const deleted = buildPlatformAdminSuccessResponse(null);
      expect(deleted.status).toBe(200);
      expect(deleted.headers.get('Cache-Control')).toBe('no-store');
      expect(await deleted.json()).toEqual({
        success: true,
        data: null,
      });
    });
  });

  describe('requirePlatformAdminBff and 401 refresh retry', () => {
    const originalEnv = process.env;

    beforeEach(() => {
      process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
      mockCookieGet.mockReset();
      mockCookieSet.mockReset();
    });

    afterEach(() => {
      process.env = originalEnv;
    });

    it('refreshes missing nt_access_token for SUPERADMIN and persists rotated cookies', async () => {
      mockCookieGet.mockImplementation((name: string) =>
        name === 'nt_refresh_token' ? { name, value: 'valid-sa-rt' } : undefined
      );

      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: 'fresh-sa-jwt',
              refreshToken: 'fresh-sa-rt',
              expiresIn: 300,
              refreshExpiresIn: 1800,
              userId: 'sa-1',
              email: 'sa@nextturn.vn',
              fullName: 'Quản trị nền tảng',
              roles: ['SUPERADMIN'],
              primaryRole: 'SUPERADMIN',
              tenantCode: null,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

      const result = await requirePlatformAdminBff();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.accessToken).toBe('fresh-sa-jwt');
        expect(result.session.primaryRole).toBe('SUPERADMIN');
      }
      expect(mockCookieSet).toHaveBeenCalledWith(
        'nt_access_token',
        'fresh-sa-jwt',
        expect.objectContaining({ httpOnly: true, sameSite: 'lax', maxAge: 300 })
      );
    });

    it('refreshes once and retries proxyPlatformAdminBackend on upstream 401', async () => {
      mockCookieGet.mockImplementation((name: string) =>
        name === 'nt_refresh_token' ? { name, value: 'sa-skew-rt' } : undefined
      );

      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ success: false, errorCode: 'SYS_008' }), { status: 401 })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              success: true,
              data: {
                accessToken: 'retried-sa-jwt',
                refreshToken: 'retried-sa-rt',
                expiresIn: 300,
                refreshExpiresIn: 1800,
                userId: 'sa-1',
                email: 'sa@nextturn.vn',
                fullName: 'Quản trị nền tảng',
                roles: ['SUPERADMIN'],
                primaryRole: 'SUPERADMIN',
                tenantCode: null,
              },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ success: true, data: { totalTenants: 5 } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        );

      const result = await proxyPlatformAdminBackend({
        auth: {
          backendUrl: 'http://backend.internal:8080',
          accessToken: 'stale-sa-jwt',
        },
        method: 'GET',
        path: '/api/v1/central/dashboard/overview',
      });

      expect(fetchSpy).toHaveBeenCalledTimes(3);
      expect(result).toEqual({
        ok: true,
        status: 200,
        payload: { success: true, data: { totalTenants: 5 } },
      });
      const retryHeaders = new Headers(fetchSpy.mock.calls[2]?.[1]?.headers);
      expect(retryHeaders.get('authorization')).toBe('Bearer retried-sa-jwt');
    });
  });
});
