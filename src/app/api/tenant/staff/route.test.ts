/**
 * @jest-environment node
 */

import { DELETE, GET as GET_STAFF, PUT as PUT_STAFF } from './[staffId]/route';
import { PUT as PUT_SERVICES } from './[staffId]/services/route';
import { GET, POST } from './route';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

function stubTenantAdmin() {
  mockCookieGet.mockImplementation((name: string) => {
    if (name === 'nt_access_token') {
      return { name, value: 'tenant-admin-jwt' };
    }
    if (name === 'nt_session_meta') {
      return {
        name,
        value: JSON.stringify({
          userId: 'ta-1',
          email: 'admin@pk-alpha.vn',
          fullName: 'Nguyễn Văn An',
          primaryRole: 'TENANT_ADMIN',
          roles: ['TENANT_ADMIN'],
          tenantCode: 'pk-alpha',
        }),
      };
    }
    return undefined;
  });
}

describe('/api/tenant/staff BFF routes', () => {
  const originalBackendUrl = process.env.NEXTTURN_BACKEND_URL;

  beforeEach(() => {
    process.env.NEXTTURN_BACKEND_URL = 'http://backend.local:8080';
    stubTenantAdmin();
  });

  afterEach(() => {
    if (originalBackendUrl === undefined) {
      delete process.env.NEXTTURN_BACKEND_URL;
    } else {
      process.env.NEXTTURN_BACKEND_URL = originalBackendUrl;
    }
    mockCookieGet.mockReset();
    jest.restoreAllMocks();
  });

  it('caps size to 100 and sanitizes sort whitelist on GET /api/tenant/staff', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: 'stf-1',
              staffCode: 'STF-001',
              fullName: 'Bác sĩ Lan',
              email: 'lan@pk-alpha.vn',
              phoneNumber: '0901234567',
              role: 'SPECIALIST',
              status: 'ACTIVE',
              assignedServices: [],
            },
          ],
          pagination: { page: 0, size: 100, totalElements: 1, totalPages: 1 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(
      new Request('http://localhost:3000/api/tenant/staff?page=1&size=999&sort=unknown&dir=wrong')
    );

    expect(response.status).toBe(200);
    const [calledUrl] = fetchSpy.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.searchParams.get('size')).toBe('100');
    expect(parsedUrl.searchParams.get('sort')).toBe('staffCode,asc');
    const body = await response.json();
    expect(body.data.items[0].role).toBe('SERVICE_POINT');
  });

  it('translates SERVICE_POINT and legacy SPECIALIST roles bidirectionally across GET, POST, GET/[id], and PUT/[id]', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [
              {
                id: 'stf-1',
                staffCode: 'STF-001',
                fullName: 'Bác sĩ Lan',
                email: 'lan@pk-alpha.vn',
                phoneNumber: '0901234567',
                role: 'SPECIALIST',
                status: 'ACTIVE',
                assignedServices: [],
              },
            ],
            pagination: { page: 0, size: 20, totalElements: 1, totalPages: 1 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [],
            pagination: { page: 0, size: 20, totalElements: 0, totalPages: 0 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 'stf-2',
              staffCode: 'STF-002',
              fullName: 'Bác sĩ Minh',
              email: 'minh@pk-alpha.vn',
              phoneNumber: '0912345678',
              role: 'SPECIALIST',
              status: 'ACTIVE',
              assignedServices: [],
            },
          }),
          { status: 201, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 'stf-2',
              staffCode: 'STF-002',
              fullName: 'Bác sĩ Minh',
              email: 'minh@pk-alpha.vn',
              phoneNumber: '0912345678',
              role: 'SPECIALIST',
              status: 'ACTIVE',
              assignedServices: [],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 'stf-2',
              staffCode: 'STF-002',
              fullName: 'Bác sĩ Minh',
              email: 'minh@pk-alpha.vn',
              phoneNumber: '0912345679',
              role: 'SPECIALIST',
              status: 'ACTIVE',
              assignedServices: [],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      );

    // GET ?role=SERVICE_POINT -> upstream ?role=SPECIALIST, response role=SERVICE_POINT
    const listResp = await GET(
      new Request('http://localhost:3000/api/tenant/staff?role=SERVICE_POINT')
    );
    expect(listResp.status).toBe(200);
    expect(new URL(String(fetchSpy.mock.calls[0]?.[0])).searchParams.get('role')).toBe(
      'SPECIALIST'
    );
    const listBody = await listResp.json();
    expect(listBody.data.items[0].role).toBe('SERVICE_POINT');

    // Legacy bookmark GET ?role=SPECIALIST -> upstream ?role=SPECIALIST
    const legacyResp = await GET(
      new Request('http://localhost:3000/api/tenant/staff?role=SPECIALIST')
    );
    expect(legacyResp.status).toBe(200);
    expect(new URL(String(fetchSpy.mock.calls[1]?.[0])).searchParams.get('role')).toBe(
      'SPECIALIST'
    );

    // POST role=SERVICE_POINT -> upstream role=SPECIALIST, response role=SERVICE_POINT
    const createResp = await POST(
      new Request('http://localhost:3000/api/tenant/staff', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Bác sĩ Minh',
          email: 'minh@pk-alpha.vn',
          phoneNumber: '0912345678',
          role: 'SERVICE_POINT',
        }),
      })
    );
    expect(createResp.status).toBe(201);
    expect(JSON.parse(String(fetchSpy.mock.calls[2]?.[1]?.body)).role).toBe('SPECIALIST');
    expect((await createResp.json()).data.role).toBe('SERVICE_POINT');

    // GET /[staffId] -> response role=SERVICE_POINT
    const detailResp = await GET_STAFF(
      new Request('http://localhost:3000/api/tenant/staff/stf-2'),
      { params: Promise.resolve({ staffId: 'stf-2' }) }
    );
    expect(detailResp.status).toBe(200);
    expect((await detailResp.json()).data.role).toBe('SERVICE_POINT');

    // PUT /[staffId] role=SERVICE_POINT -> upstream role=SPECIALIST, response role=SERVICE_POINT
    const updateResp = await PUT_STAFF(
      new Request('http://localhost:3000/api/tenant/staff/stf-2', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Bác sĩ Minh',
          phoneNumber: '0912345679',
          role: 'SERVICE_POINT',
          status: 'ACTIVE',
        }),
      }),
      { params: Promise.resolve({ staffId: 'stf-2' }) }
    );
    expect(updateResp.status).toBe(200);
    expect(JSON.parse(String(fetchSpy.mock.calls[4]?.[1]?.body)).role).toBe('SPECIALIST');
    expect((await updateResp.json()).data.role).toBe('SERVICE_POINT');
  });

  it('normalizes null assignedServices to [] on POST /api/tenant/staff and rejects non-array values', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'stf-3',
            staffCode: 'STF-003',
            fullName: 'Nguyễn Văn D',
            email: 'd@pk-alpha.vn',
            phoneNumber: '0901234567',
            role: 'COUNTER',
            status: 'ACTIVE',
            assignedServices: null,
          },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      new Request('http://localhost:3000/api/tenant/staff', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Nguyễn Văn D',
          email: 'd@pk-alpha.vn',
          phoneNumber: '0901234567',
          role: 'COUNTER',
        }),
      })
    );

    expect(response.status).toBe(201);
    expect((await response.json()).data.assignedServices).toEqual([]);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'stf-4',
            staffCode: 'STF-004',
            fullName: 'Nguyễn Văn E',
            email: 'e@pk-alpha.vn',
            phoneNumber: '0901234567',
            role: 'COUNTER',
            status: 'ACTIVE',
            assignedServices: 'not-an-array',
          },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } }
      )
    );

    const invalidResponse = await POST(
      new Request('http://localhost:3000/api/tenant/staff', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Nguyễn Văn E',
          email: 'e@pk-alpha.vn',
          phoneNumber: '0901234567',
          role: 'COUNTER',
        }),
      })
    );

    expect(invalidResponse.status).toBe(502);
    expect((await invalidResponse.json()).errorCode).toBe('SYS_005');
  });

  it('hardcodes hardDelete=false on DELETE /api/tenant/staff/[staffId]', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await DELETE(
      new Request('http://localhost:3000/api/tenant/staff/stf-1?hardDelete=true', {
        method: 'DELETE',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
        },
      }),
      { params: Promise.resolve({ staffId: 'stf-1' }) }
    );

    expect(response.status).toBe(200);
    const [calledUrl] = fetchSpy.mock.calls[0];
    const parsedUrl = new URL(String(calledUrl));
    expect(parsedUrl.searchParams.get('hardDelete')).toBe('false');
  });

  it('validates Vietnamese phone on POST and surfaces STF_006 warning on PUT deactivation', async () => {
    const badPhoneResp = await POST(
      new Request('http://localhost:3000/api/tenant/staff', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Nguyễn Văn B',
          email: 'b@pk-alpha.vn',
          phoneNumber: '0123456789',
          role: 'COUNTER',
        }),
      })
    );
    expect(badPhoneResp.status).toBe(400);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'STF_006',
          message: 'Staff has scheduled shifts',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const stf006Resp = await PUT_STAFF(
      new Request('http://localhost:3000/api/tenant/staff/stf-1', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Bác sĩ Lan',
          phoneNumber: '0901234567',
          role: 'SERVICE_POINT',
          status: 'INACTIVE',
        }),
      }),
      { params: Promise.resolve({ staffId: 'stf-1' }) }
    );

    expect(stf006Resp.status).toBe(409);
    const json = await stf006Resp.json();
    expect(json.message).toContain('ca làm việc đã lên lịch');
    expect(json.message).not.toContain('STF_006');
  });

  it('deduplicates serviceIds and rejects empty assignment on PUT /services', async () => {
    const emptyResp = await PUT_SERVICES(
      new Request('http://localhost:3000/api/tenant/staff/stf-1/services', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ serviceIds: [] }),
      }),
      { params: Promise.resolve({ staffId: 'stf-1' }) }
    );
    expect(emptyResp.status).toBe(400);

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'stf-1',
            staffCode: 'STF-001',
            fullName: 'Bác sĩ Lan',
            role: 'SPECIALIST',
            status: 'ACTIVE',
            assignedServices: [],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const okResp = await PUT_SERVICES(
      new Request('http://localhost:3000/api/tenant/staff/stf-1/services', {
        method: 'PUT',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ serviceIds: ['svc-1', 'svc-1', 'svc-2'] }),
      }),
      { params: Promise.resolve({ staffId: 'stf-1' }) }
    );

    expect(okResp.status).toBe(200);
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({ serviceIds: ['svc-1', 'svc-2'] });
    expect((await okResp.json()).data.role).toBe('SERVICE_POINT');
  });

  it('maps STF_002, STF_003, STF_005, and STF_007 to accurate Vietnamese copy without raw codes or provider names', async () => {
    const cases: Array<{
      errorCode: string;
      status: number;
      rawMessage: string;
      expectedSubstring: string;
      invoke: () => Promise<Response>;
    }> = [
      {
        errorCode: 'STF_002',
        status: 404,
        rawMessage: 'Nhân viên không tồn tại trong hệ thống hoặc đã bị xóa.',
        expectedSubstring: 'Không tìm thấy nhân sự',
        invoke: () =>
          GET_STAFF(new Request('http://localhost:3000/api/tenant/staff/stf-missing'), {
            params: Promise.resolve({ staffId: 'stf-missing' }),
          }),
      },
      {
        errorCode: 'STF_003',
        status: 400,
        rawMessage: 'Nhân viên không ở trạng thái hoạt động.',
        expectedSubstring: 'ngừng hoạt động',
        invoke: () =>
          PUT_SERVICES(
            new Request('http://localhost:3000/api/tenant/staff/stf-inactive/services', {
              method: 'PUT',
              headers: {
                origin: 'http://localhost:3000',
                'sec-fetch-site': 'same-origin',
                'content-type': 'application/json',
              },
              body: JSON.stringify({ serviceIds: ['svc-1'] }),
            }),
            { params: Promise.resolve({ staffId: 'stf-inactive' }) }
          ),
      },
      {
        errorCode: 'STF_005',
        status: 500,
        rawMessage: 'Lỗi đồng bộ tài khoản xác thực Keycloak.',
        expectedSubstring: 'đồng bộ tài khoản',
        invoke: () =>
          POST(
            new Request('http://localhost:3000/api/tenant/staff', {
              method: 'POST',
              headers: {
                origin: 'http://localhost:3000',
                'sec-fetch-site': 'same-origin',
                'content-type': 'application/json',
              },
              body: JSON.stringify({
                fullName: 'Nguyễn Văn C',
                email: 'c@pk-alpha.vn',
                phoneNumber: '0901234567',
                role: 'COUNTER',
              }),
            })
          ),
      },
      {
        errorCode: 'STF_007',
        status: 409,
        rawMessage:
          'Hệ thống tuyệt đối từ chối thao tác Xóa vật lý (Hard delete) bản ghi nhân sự nếu nhân viên đó đã từng có lịch sử.',
        expectedSubstring: 'xóa vĩnh viễn',
        invoke: () =>
          DELETE(
            new Request('http://localhost:3000/api/tenant/staff/stf-1', {
              method: 'DELETE',
              headers: {
                origin: 'http://localhost:3000',
                'sec-fetch-site': 'same-origin',
              },
            }),
            { params: Promise.resolve({ staffId: 'stf-1' }) }
          ),
      },
    ];

    for (const testCase of cases) {
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: testCase.errorCode,
            message: testCase.rawMessage,
          }),
          { status: testCase.status, headers: { 'content-type': 'application/json' } }
        )
      );

      const response = await testCase.invoke();
      expect(response.status).toBe(testCase.status);
      const json = await response.json();
      expect(json.errorCode).toBe(testCase.errorCode);
      expect(json.message).toContain(testCase.expectedSubstring);
      expect(json.message).not.toMatch(/STF_\d+/);
      expect(json.message).not.toMatch(/keycloak/i);
      expect(json.message).not.toMatch(/hard delete/i);
    }
  });
});
