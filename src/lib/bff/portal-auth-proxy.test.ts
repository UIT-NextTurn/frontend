/** @jest-environment node */

import { NextResponse } from 'next/server';
import { z } from 'zod';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import type { RefreshServerSessionSuccess } from '@/lib/bff/auth-token-proxy';
import {
  buildUpstreamUrl,
  buildZodValidationErrorResponse,
  executeAuthenticatedJsonFetch,
  executeWithUnauthorizedRetry,
  readJsonBody,
  requirePortalSession,
  resolveLazyBackendUrl,
} from '@/lib/bff/portal-auth-proxy';

const mockResolveBffSessionCookies = jest.fn();
const mockRefreshBffSessionAfterUnauthorized = jest.fn();
const mockClearServerSessionCookies = jest.fn();
const mockEnforceCsrfProtection = jest.fn();

jest.mock('@/lib/auth/session-cookies', () => ({
  clearServerSessionCookies: (...args: unknown[]) => mockClearServerSessionCookies(...args),
}));

jest.mock('@/lib/bff/auth-token-proxy', () => ({
  resolveBffSessionCookies: (...args: unknown[]) => mockResolveBffSessionCookies(...args),
  refreshBffSessionAfterUnauthorized: (...args: unknown[]) =>
    mockRefreshBffSessionAfterUnauthorized(...args),
}));

jest.mock('@/lib/bff/csrf', () => ({
  enforceCsrfProtection: (...args: unknown[]) => mockEnforceCsrfProtection(...args),
}));

function buildSession(overrides: Partial<AuthUserSummary> = {}): AuthUserSummary {
  return {
    userId: 'user-1',
    email: 'staff@pk-alpha.vn',
    fullName: 'Lê Minh',
    primaryRole: 'COUNTER_STAFF',
    roles: ['COUNTER_STAFF'],
    tenantCode: 'pk-alpha',
    ...overrides,
  };
}

function buildRefreshedSession(
  overrides: Partial<AuthUserSummary> = {},
  accessToken: string = 'refreshed-jwt'
): RefreshServerSessionSuccess {
  const session = buildSession(overrides);
  return {
    ok: true,
    session,
    redirectPath: '/counter',
    tokenData: {
      accessToken,
      refreshToken: 'refreshed-rt',
      expiresIn: 300,
      refreshExpiresIn: 1800,
      userId: session.userId,
      email: session.email,
      fullName: session.fullName,
      roles: session.roles,
      primaryRole: session.primaryRole,
      tenantCode: session.tenantCode,
    },
  };
}

describe('portal-auth-proxy', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
    mockResolveBffSessionCookies.mockReset();
    mockRefreshBffSessionAfterUnauthorized.mockReset();
    mockClearServerSessionCookies.mockReset();
    mockEnforceCsrfProtection.mockReset();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  describe('requirePortalSession', () => {
    it('enforces CSRF before resolving cookies when requireCsrf is true', async () => {
      const csrfError = NextResponse.json(
        { success: false, errorCode: 'SYS_009' },
        { status: 403 }
      );
      mockEnforceCsrfProtection.mockReturnValueOnce(csrfError);

      const result = await requirePortalSession({
        request: new Request('http://localhost:3000/api/counter/call-next', { method: 'POST' }),
        requireCsrf: true,
        allowedRoles: new Set(['COUNTER_STAFF']),
        requireTenantCode: true,
        forbiddenMessage: 'Không có quyền.',
      });

      expect(result).toEqual({ ok: false, response: csrfError });
      expect(mockResolveBffSessionCookies).not.toHaveBeenCalled();
    });

    it('passes through cookie resolution failures directly', async () => {
      const unauthResponse = NextResponse.json(
        { success: false, errorCode: 'SYS_008' },
        { status: 401 }
      );
      mockEnforceCsrfProtection.mockReturnValueOnce(null);
      mockResolveBffSessionCookies.mockResolvedValueOnce({ ok: false, response: unauthResponse });

      const result = await requirePortalSession({
        request: new Request('http://localhost:3000/api/tenant/services', { method: 'POST' }),
        requireCsrf: true,
        allowedRoles: new Set(['TENANT_ADMIN']),
        requireTenantCode: true,
        forbiddenMessage: 'Không có quyền.',
      });

      expect(result).toEqual({ ok: false, response: unauthResponse });
    });

    it('returns 403 SYS_009 with portal forbiddenMessage when role is not allowed', async () => {
      mockResolveBffSessionCookies.mockResolvedValueOnce({
        ok: true,
        accessToken: 'cs-jwt',
        session: buildSession({ primaryRole: 'COUNTER_STAFF' }),
        refreshed: false,
      });

      const result = await requirePortalSession({
        allowedRoles: new Set(['SUPERADMIN']),
        forbiddenMessage: 'Bạn không có quyền truy cập khu vực Quản trị viên nền tảng.',
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.response.status).toBe(403);
        expect(await result.response.json()).toEqual({
          success: false,
          errorCode: 'SYS_009',
          message: 'Bạn không có quyền truy cập khu vực Quản trị viên nền tảng.',
        });
      }
    });

    it('returns 403 SYS_009 when requireTenantCode is true and session.tenantCode is missing', async () => {
      mockResolveBffSessionCookies.mockResolvedValueOnce({
        ok: true,
        accessToken: 'ta-jwt',
        session: buildSession({ primaryRole: 'TENANT_ADMIN', tenantCode: null }),
        refreshed: false,
      });

      const result = await requirePortalSession({
        allowedRoles: new Set(['TENANT_ADMIN']),
        requireTenantCode: true,
        forbiddenMessage: 'Bạn không có quyền thực hiện thao tác này.',
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.response.status).toBe(403);
        expect(await result.response.json()).toEqual({
          success: false,
          errorCode: 'SYS_009',
          message: 'Bạn không có quyền thực hiện thao tác này.',
        });
      }
    });

    it('returns tenantCode on success for Counter Staff and Tenant Administrator sessions', async () => {
      const session = buildSession({ primaryRole: 'COUNTER_STAFF', tenantCode: 'pk-alpha' });
      mockResolveBffSessionCookies.mockResolvedValueOnce({
        ok: true,
        accessToken: 'cs-jwt',
        session,
        refreshed: false,
      });

      const result = await requirePortalSession({
        allowedRoles: new Set(['COUNTER_STAFF', 'TENANT_ADMIN']),
        requireTenantCode: true,
        forbiddenMessage: 'Bạn không có quyền thực hiện thao tác này.',
      });

      expect(result).toEqual({
        ok: true,
        accessToken: 'cs-jwt',
        tenantCode: 'pk-alpha',
        session,
      });
    });

    it('resolves backendUrl eagerly for Platform Administrator sessions and returns 503 when unconfigured', async () => {
      const session = buildSession({
        primaryRole: 'SUPERADMIN',
        roles: ['SUPERADMIN'],
        tenantCode: null,
      });
      mockResolveBffSessionCookies.mockResolvedValue({
        ok: true,
        accessToken: 'sa-jwt',
        session,
        refreshed: false,
      });

      const okResult = await requirePortalSession({
        allowedRoles: new Set(['SUPERADMIN']),
        forbiddenMessage: 'Không có quyền.',
        resolveBackendUrl: {
          configErrorMessage: 'Nền tảng quản trị chưa sẵn sàng. Vui lòng thử lại sau.',
        },
      });
      expect(okResult).toEqual({
        ok: true,
        accessToken: 'sa-jwt',
        session,
        backendUrl: 'http://backend.internal:8080',
      });

      delete process.env.NEXTTURN_BACKEND_URL;
      const errResult = await requirePortalSession({
        allowedRoles: new Set(['SUPERADMIN']),
        forbiddenMessage: 'Không có quyền.',
        resolveBackendUrl: {
          configErrorMessage: 'Nền tảng quản trị chưa sẵn sàng. Vui lòng thử lại sau.',
        },
      });
      expect(errResult.ok).toBe(false);
      if (!errResult.ok) {
        expect(errResult.response.status).toBe(503);
        expect(await errResult.response.json()).toEqual({
          success: false,
          errorCode: 'SYS_001',
          message: 'Nền tảng quản trị chưa sẵn sàng. Vui lòng thử lại sau.',
        });
      }
    });
  });

  describe('resolveLazyBackendUrl', () => {
    it('returns backendUrl when configured and null when NEXTTURN_BACKEND_URL is missing', () => {
      expect(resolveLazyBackendUrl()).toBe('http://backend.internal:8080');

      delete process.env.NEXTTURN_BACKEND_URL;
      expect(resolveLazyBackendUrl()).toBeNull();
    });
  });

  describe('buildUpstreamUrl', () => {
    it('assembles URLs from Record query params omitting empty and undefined values', () => {
      const url = buildUpstreamUrl('http://backend.internal:8080', '/api/v1/services', {
        status: 'ACTIVE',
        servicePoint: '',
        search: undefined,
        page: '1',
      });

      expect(url).toBe('http://backend.internal:8080/api/v1/services?status=ACTIVE&page=1');
    });

    it('assembles URLs from URLSearchParams omitting empty values', () => {
      const params = new URLSearchParams();
      params.set('days', '30');
      params.set('tenantCode', '');
      params.set('status', 'PENDING');

      const url = buildUpstreamUrl(
        'http://backend.internal:8080',
        '/api/v1/central/tenants',
        params
      );

      expect(url).toBe(
        'http://backend.internal:8080/api/v1/central/tenants?days=30&status=PENDING'
      );
    });

    it('returns base path when query is omitted', () => {
      expect(buildUpstreamUrl('http://backend.internal:8080', '/api/v1/queue/snapshot')).toBe(
        'http://backend.internal:8080/api/v1/queue/snapshot'
      );
    });
  });

  describe('executeWithUnauthorizedRetry', () => {
    interface SimpleRetryResult {
      ok: boolean;
      status: number;
      networkError?: boolean;
      token?: string;
    }

    it('returns initial result without refreshing on non-401 responses or 401 network errors', async () => {
      const okResult = await executeWithUnauthorizedRetry<SimpleRetryResult>({
        initialAccessToken: 'jwt-1',
        executeInitial: async () => ({ ok: true, status: 200 }),
        isAuthorizedSession: () => true,
        executeRetry: async () => ({ ok: true, status: 201 }),
      });
      expect(okResult).toEqual({ ok: true, status: 200 });

      const networkErrResult = await executeWithUnauthorizedRetry<SimpleRetryResult>({
        initialAccessToken: 'jwt-1',
        executeInitial: async () => ({ ok: false, status: 401, networkError: true }),
        isAuthorizedSession: () => true,
        executeRetry: async () => ({ ok: true, status: 200 }),
      });
      expect(networkErrResult).toEqual({ ok: false, status: 401, networkError: true });
      expect(mockRefreshBffSessionAfterUnauthorized).not.toHaveBeenCalled();
    });

    it('refreshes once and retries when refreshed session satisfies isAuthorizedSession', async () => {
      const refreshed = buildRefreshedSession({ primaryRole: 'TENANT_ADMIN' }, 'retry-jwt');
      mockRefreshBffSessionAfterUnauthorized.mockResolvedValueOnce(refreshed);
      const executeRetry = jest.fn(async (next: RefreshServerSessionSuccess) => ({
        ok: true,
        status: 200,
        token: next.tokenData.accessToken,
      }));

      const result = await executeWithUnauthorizedRetry<SimpleRetryResult>({
        initialAccessToken: 'stale-jwt',
        executeInitial: async () => ({ ok: false, status: 401, token: 'stale-jwt' }),
        isAuthorizedSession: (session) =>
          session.primaryRole === 'TENANT_ADMIN' && Boolean(session.tenantCode),
        executeRetry,
      });

      expect(executeRetry).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ ok: true, status: 200, token: 'retry-jwt' });
    });

    it('returns initial 401 when refresh fails or refreshed session is not authorized', async () => {
      mockRefreshBffSessionAfterUnauthorized
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(buildRefreshedSession({ primaryRole: 'COUNTER_STAFF' }));
      const executeRetry = jest.fn(async () => ({ ok: true, status: 200 }));

      const nullRefreshResult = await executeWithUnauthorizedRetry<SimpleRetryResult>({
        initialAccessToken: 'stale-jwt-1',
        executeInitial: async () => ({ ok: false, status: 401 }),
        isAuthorizedSession: () => true,
        executeRetry,
      });
      expect(nullRefreshResult).toEqual({ ok: false, status: 401 });

      const forbiddenRefreshResult = await executeWithUnauthorizedRetry<SimpleRetryResult>({
        initialAccessToken: 'stale-jwt-2',
        executeInitial: async () => ({ ok: false, status: 401 }),
        isAuthorizedSession: (session) => session.primaryRole === 'SUPERADMIN',
        executeRetry,
      });
      expect(forbiddenRefreshResult).toEqual({ ok: false, status: 401 });
      expect(mockRefreshBffSessionAfterUnauthorized).toHaveBeenCalledTimes(2);
      expect(executeRetry).not.toHaveBeenCalled();
      expect(mockClearServerSessionCookies).not.toHaveBeenCalled();
    });

    it('clears server session cookies when post-refresh retry still returns non-network HTTP 401', async () => {
      const refreshed = buildRefreshedSession({ primaryRole: 'TENANT_ADMIN' }, 'retry-jwt');
      mockRefreshBffSessionAfterUnauthorized.mockResolvedValueOnce(refreshed);

      const result = await executeWithUnauthorizedRetry<SimpleRetryResult>({
        initialAccessToken: 'stale-jwt',
        executeInitial: async () => ({ ok: false, status: 401 }),
        isAuthorizedSession: () => true,
        executeRetry: async () => ({ ok: false, status: 401 }),
      });

      expect(result).toEqual({ ok: false, status: 401 });
      expect(mockClearServerSessionCookies).toHaveBeenCalledTimes(1);
    });

    it('preserves server session cookies when post-refresh retry fails with networkError or 5xx', async () => {
      const refreshed = buildRefreshedSession({ primaryRole: 'TENANT_ADMIN' }, 'retry-jwt');
      mockRefreshBffSessionAfterUnauthorized
        .mockResolvedValueOnce(refreshed)
        .mockResolvedValueOnce(refreshed);

      const networkRetryResult = await executeWithUnauthorizedRetry<SimpleRetryResult>({
        initialAccessToken: 'stale-jwt-net',
        executeInitial: async () => ({ ok: false, status: 401 }),
        isAuthorizedSession: () => true,
        executeRetry: async () => ({ ok: false, status: 401, networkError: true }),
      });
      expect(networkRetryResult).toEqual({ ok: false, status: 401, networkError: true });

      const outageRetryResult = await executeWithUnauthorizedRetry<SimpleRetryResult>({
        initialAccessToken: 'stale-jwt-503',
        executeInitial: async () => ({ ok: false, status: 401 }),
        isAuthorizedSession: () => true,
        executeRetry: async () => ({ ok: false, status: 503 }),
      });
      expect(outageRetryResult).toEqual({ ok: false, status: 503 });
      expect(mockClearServerSessionCookies).not.toHaveBeenCalled();
    });
  });

  describe('executeAuthenticatedJsonFetch', () => {
    it('sends X-Tenant-Code, JSON body, and captures Date header when enabled', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { servicePoint: 'Phòng 101' } }), {
          status: 201,
          headers: { date: 'Fri, 25 Dec 2026 04:00:00 GMT' },
        })
      );

      const result = await executeAuthenticatedJsonFetch({
        url: 'http://backend.internal:8080/api/v1/queue/call',
        method: 'POST',
        accessToken: 'cs-jwt',
        tenantCode: 'pk-alpha',
        body: { servicePointId: 'sp-1' },
        captureDateHeader: true,
      });

      expect(fetchSpy).toHaveBeenCalledWith('http://backend.internal:8080/api/v1/queue/call', {
        method: 'POST',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          Authorization: 'Bearer cs-jwt',
          'X-Tenant-Code': 'pk-alpha',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ servicePointId: 'sp-1' }),
      });
      expect(result).toEqual({
        ok: true,
        status: 201,
        payload: { success: true, data: { servicePoint: 'Phòng 101' } },
        dateHeader: 'Fri, 25 Dec 2026 04:00:00 GMT',
      });
    });

    it('supports credentials: omit, HTTP 204 noContent, and invalidJsonPolicy: error', async () => {
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(
          new Response('<html>bad gateway</html>', {
            status: 502,
            headers: { 'retry-after': '15' },
          })
        );

      const noContentResult = await executeAuthenticatedJsonFetch({
        url: 'http://backend.internal:8080/api/v1/central/tenants/t-1',
        method: 'DELETE',
        accessToken: 'sa-jwt',
        credentialsOmit: true,
        handleNoContent: true,
        invalidJsonPolicy: 'error',
        networkErrorStatus: 503,
      });

      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        'http://backend.internal:8080/api/v1/central/tenants/t-1',
        {
          method: 'DELETE',
          cache: 'no-store',
          credentials: 'omit',
          headers: {
            Accept: 'application/json',
            Authorization: 'Bearer sa-jwt',
          },
        }
      );
      expect(noContentResult).toEqual({
        ok: true,
        status: 204,
        payload: null,
        noContent: true,
      });

      const invalidJsonResult = await executeAuthenticatedJsonFetch({
        url: 'http://backend.internal:8080/api/v1/central/tenants',
        method: 'GET',
        accessToken: 'sa-jwt',
        credentialsOmit: true,
        handleNoContent: true,
        invalidJsonPolicy: 'error',
        networkErrorStatus: 503,
      });

      expect(invalidJsonResult).toEqual({
        ok: false,
        status: 502,
        payload: null,
        retryAfterHeader: '15',
        invalidJson: true,
      });
    });

    it('falls back to null payload under null-fallback policy and preserves networkErrorStatus', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(new Response('not-json', { status: 500 }))
        .mockRejectedValueOnce(new TypeError('connection refused'))
        .mockRejectedValueOnce(new TypeError('connection refused'));

      const nullFallback = await executeAuthenticatedJsonFetch({
        url: 'http://backend.internal:8080/api/v1/services',
        method: 'GET',
        accessToken: 'ta-jwt',
        tenantCode: 'pk-alpha',
        invalidJsonPolicy: 'null-fallback',
        networkErrorStatus: 502,
      });
      expect(nullFallback).toEqual({
        ok: false,
        status: 500,
        payload: null,
        retryAfterHeader: null,
      });

      const netErr502WithDate = await executeAuthenticatedJsonFetch({
        url: 'http://backend.internal:8080/api/v1/queue/snapshot',
        method: 'GET',
        accessToken: 'cs-jwt',
        tenantCode: 'pk-alpha',
        networkErrorStatus: 502,
        captureDateHeader: true,
      });
      expect(netErr502WithDate).toEqual({
        ok: false,
        status: 502,
        payload: null,
        retryAfterHeader: null,
        dateHeader: null,
        networkError: true,
      });

      const netErr503 = await executeAuthenticatedJsonFetch({
        url: 'http://backend.internal:8080/api/v1/central/overview',
        method: 'GET',
        accessToken: 'sa-jwt',
        networkErrorStatus: 503,
      });
      expect(netErr503).toEqual({
        ok: false,
        status: 503,
        payload: null,
        retryAfterHeader: null,
        networkError: true,
      });
    });

    it('captures Date header on non-ok, 204, and invalid-JSON responses when captureDateHeader is true', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          new Response(null, {
            status: 204,
            headers: { date: 'Fri, 25 Dec 2026 04:01:00 GMT' },
          })
        )
        .mockResolvedValueOnce(
          new Response('bad-json', {
            status: 502,
            headers: { date: 'Fri, 25 Dec 2026 04:02:00 GMT', 'retry-after': '10' },
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ success: false, errorCode: 'QUEUE_001' }), {
            status: 409,
            headers: { date: 'Fri, 25 Dec 2026 04:03:00 GMT' },
          })
        );

      const res204 = await executeAuthenticatedJsonFetch({
        url: 'http://backend.internal:8080/api/v1/test',
        method: 'DELETE',
        accessToken: 'cs-jwt',
        handleNoContent: true,
        captureDateHeader: true,
      });
      expect(res204).toEqual({
        ok: true,
        status: 204,
        payload: null,
        noContent: true,
        dateHeader: 'Fri, 25 Dec 2026 04:01:00 GMT',
      });

      const resInvalidJson = await executeAuthenticatedJsonFetch({
        url: 'http://backend.internal:8080/api/v1/test',
        method: 'GET',
        accessToken: 'cs-jwt',
        invalidJsonPolicy: 'error',
        captureDateHeader: true,
      });
      expect(resInvalidJson).toEqual({
        ok: false,
        status: 502,
        payload: null,
        retryAfterHeader: '10',
        dateHeader: 'Fri, 25 Dec 2026 04:02:00 GMT',
        invalidJson: true,
      });

      const resError = await executeAuthenticatedJsonFetch({
        url: 'http://backend.internal:8080/api/v1/test',
        method: 'POST',
        accessToken: 'cs-jwt',
        captureDateHeader: true,
      });
      expect(resError).toEqual({
        ok: false,
        status: 409,
        payload: { success: false, errorCode: 'QUEUE_001' },
        retryAfterHeader: null,
        dateHeader: 'Fri, 25 Dec 2026 04:03:00 GMT',
      });
    });
  });

  describe('readJsonBody and buildZodValidationErrorResponse', () => {
    it('parses valid JSON request bodies and returns null for malformed JSON', async () => {
      const validRequest = new Request('http://localhost:3000/api/tenant/services', {
        method: 'POST',
        body: JSON.stringify({ name: 'Khám tổng quát' }),
      });
      expect(await readJsonBody(validRequest)).toEqual({ name: 'Khám tổng quát' });

      const invalidRequest = new Request('http://localhost:3000/api/tenant/services', {
        method: 'POST',
        body: '{invalid-json',
      });
      expect(await readJsonBody(invalidRequest)).toBeNull();
    });

    it('formats Zod issues into a 400 SYS_002 response keeping the first message per string field', async () => {
      const schema = z.object({
        serviceName: z
          .string()
          .min(3, 'Tên dịch vụ quá ngắn.')
          .regex(/^[A-Z]/, 'Phải bắt đầu bằng chữ hoa.'),
        durationMinutes: z.number().min(5, 'Thời lượng tối thiểu 5 phút.'),
      });

      const parsed = schema.safeParse({ serviceName: 'a', durationMinutes: 1 });
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        const response = buildZodValidationErrorResponse(
          parsed.error,
          'Dữ liệu đầu vào không hợp lệ.'
        );
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({
          success: false,
          errorCode: 'SYS_002',
          message: 'Dữ liệu đầu vào không hợp lệ.',
          data: {
            serviceName: 'Tên dịch vụ quá ngắn.',
            durationMinutes: 'Thời lượng tối thiểu 5 phút.',
          },
        });
      }
    });
  });
});
