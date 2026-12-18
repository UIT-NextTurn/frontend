/** @jest-environment node */

import { ENTERPRISE_QUOTA_PRESET } from '@/features/platform/quota-preset';

import { GET, POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

function stubSuperAdmin() {
  mockCookieGet.mockImplementation((name: string) => {
    if (name === 'nt_access_token') {
      return { name, value: 'sa-jwt' };
    }
    if (name === 'nt_session_meta') {
      return {
        name,
        value: JSON.stringify({
          userId: 'sa-1',
          email: 'super@nextturn.vn',
          fullName: 'Super Admin',
          primaryRole: 'SUPERADMIN',
          roles: ['SUPERADMIN'],
          tenantCode: null,
        }),
      };
    }
    return undefined;
  });
}

describe('/api/admin/tenants', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.internal:8080' };
    mockCookieGet.mockReset();
    stubSuperAdmin();
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('GET translates 1-based page to 0-based, falls back unwhitelisted sort to createdAt,DESC, and normalizes PaginatedResult', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: 't-1',
              tenantCode: 'pk-alpha',
              tenantName: 'Phòng khám Alpha',
              status: 'ACTIVE',
            },
          ],
          pagination: {
            page: 1,
            size: 50,
            totalElements: 60,
            totalPages: 2,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request(
        'http://localhost:3000/api/admin/tenants?page=2&size=50&sort=evilField&dir=asc&status=ACTIVE'
      )
    );

    expect(response.status).toBe(200);
    const [url] = fetchSpy.mock.calls[0] ?? [];
    expect(String(url)).toContain('page=1');
    expect(String(url)).toContain('limit=50');
    expect(String(url)).toContain('sortBy=createdAt');
    expect(String(url)).toContain('sortDirection=ASC');
    expect(String(url)).toContain('status=ACTIVE');

    const json = (await response.json()) as { data: { page: number; items: unknown[] } };
    expect(json.data.page).toBe(2);
    expect(json.data.items).toHaveLength(1);
  });

  it('POST normalizes partial quotas with ENTERPRISE_QUOTA_PRESET and omits initialPassword', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { id: 't-2', tenantCode: 'pk-beta', status: 'ACTIVE' },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      new Request('http://localhost:3000/api/admin/tenants', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost:3000',
        },
        body: JSON.stringify({
          tenantName: 'Phòng khám Beta',
          tenantCode: 'pk-beta',
          adminEmail: 'admin@beta.vn',
          phoneNumber: '0901234567',
          initialPassword: 'should-not-be-forwarded',
          quotas: { maxStaffs: 50 },
        }),
      })
    );

    expect(response.status).toBe(201);
    const [, init] = fetchSpy.mock.calls[0] ?? [];
    const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sent).not.toHaveProperty('initialPassword');
    expect(sent.quotas).toEqual({
      ...ENTERPRISE_QUOTA_PRESET,
      maxStaffs: 50,
    });
  });

  it('POST returns 400 SYS_002 instead of silently truncating or replacing invalid quota inputs', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    for (const invalidMaxStaffs of [10.7, 'abc']) {
      const response = await POST(
        new Request('http://localhost:3000/api/admin/tenants', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:3000',
          },
          body: JSON.stringify({
            tenantName: 'Phòng khám Beta',
            tenantCode: 'pk-beta',
            adminEmail: 'admin@beta.vn',
            phoneNumber: '0901234567',
            quotas: { maxStaffs: invalidMaxStaffs },
          }),
        })
      );

      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
      const json = (await response.json()) as { errorCode: string; data: Record<string, string> };
      expect(json.errorCode).toBe('SYS_002');
      expect(json.data.maxStaffs).toBeTruthy();
    }
  });
});
