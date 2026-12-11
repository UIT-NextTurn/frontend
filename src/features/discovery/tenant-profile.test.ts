/** @jest-environment node */

import { fetchTenantProfile } from './tenant-profile';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const successBody = {
  success: true,
  data: {
    tenantId: 'tenant-1',
    tenantCode: 'pk-alpha',
    tenantName: 'Phòng khám Alpha',
    status: 'ACTIVE',
    organisationId: 'org-1',
    loginUrl: 'https://id.example.com/auth?client_id=nextturn',
    allowedRoles: ['TENANT_ADMIN', 'COUNTER_STAFF'],
  },
};

describe('fetchTenantProfile', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('resolves the verified tenant name with the tenant code header', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse(successBody));

    await expect(fetchTenantProfile('pk-alpha')).resolves.toEqual({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/auth/tenant/pk-alpha`);
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(init?.credentials).toBe('omit');
    const headers = new Headers(init?.headers);
    expect(headers.get('x-tenant-code')).toBe('pk-alpha');
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('cookie')).toBeNull();
  });

  it('never returns the upstream login URL or role list', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse(successBody));

    const result = await fetchTenantProfile('pk-alpha');

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.profile).sort()).toEqual(['tenantCode', 'tenantName']);
    }
  });

  it('rejects an invalid tenant slug before any backend call', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    for (const slug of ['', 'AB', 'PK-ALPHA', 'pk alpha', 'pk_alpha']) {
      const result = await fetchTenantProfile(slug);
      expect(result).toEqual({
        ok: false,
        status: 400,
        message: 'Mã cơ sở không hợp lệ.',
      });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 503 when the backend URL is not configured', async () => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: '' };
    const fetchSpy = jest.spyOn(global, 'fetch');

    await expect(fetchTenantProfile('pk-alpha')).resolves.toEqual({
      ok: false,
      status: 503,
      message: 'Hệ thống đặt lịch chưa sẵn sàng. Vui lòng thử lại sau.',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns a clear not-found state for an unknown tenant', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({ success: false, errorCode: 'AUTH_003', message: 'Tenant not found' }, 404)
      );

    await expect(fetchTenantProfile('pk-alpha')).resolves.toEqual({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập. Vui lòng kiểm tra lại đường dẫn.',
    });
  });

  it('maps an inactive tenant without leaking the backend code', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({ success: false, errorCode: 'AUTH_004', message: 'Tenant is SUSPENDED' }, 403)
      );

    const result = await fetchTenantProfile('pk-alpha');

    expect(result).toEqual({
      ok: false,
      status: 403,
      message: 'Cơ sở hiện chưa sẵn sàng hoạt động.',
    });
    if (!result.ok) {
      expect(result.message).not.toContain('AUTH_004');
      expect(result.message).not.toContain('SUSPENDED');
    }
  });

  it('returns a retryable connectivity state when the backend is unreachable', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    await expect(fetchTenantProfile('pk-alpha')).resolves.toEqual({
      ok: false,
      status: 503,
      message: 'Không thể kết nối đến hệ thống đặt lịch. Vui lòng thử lại sau.',
    });
  });

  it('returns 502 when the upstream body is not JSON', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 200 }));

    await expect(fetchTenantProfile('pk-alpha')).resolves.toEqual({
      ok: false,
      status: 502,
      message: 'Phản hồi thông tin cơ sở không hợp lệ. Vui lòng thử lại sau.',
    });
  });

  it('returns 502 when the payload omits the tenant name', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { tenantCode: 'pk-alpha', status: 'ACTIVE' },
      })
    );

    await expect(fetchTenantProfile('pk-alpha')).resolves.toEqual({
      ok: false,
      status: 502,
      message: 'Phản hồi thông tin cơ sở không hợp lệ. Vui lòng thử lại sau.',
    });
  });
});
