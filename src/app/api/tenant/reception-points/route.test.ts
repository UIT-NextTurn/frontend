/**
 * @jest-environment node
 */

import { GET as GET_QR } from './[id]/qr/route';
import { POST as POST_ROTATE } from './[id]/rotate-static-qr/route';
import { PATCH as PATCH_STATUS } from './[id]/status/route';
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

describe('/api/tenant/reception-points BFF routes', () => {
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

  it('lists reception points and maps 409 CHECKIN_002 on POST', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              id: 'rp-1',
              pointCode: 'LOBBY-01',
              pointName: 'Sảnh chính',
              qrMode: 'DYNAMIC',
              rotationSeconds: 60,
              status: 'ACTIVE',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const listResp = await GET(new Request('http://localhost:3000/api/tenant/reception-points'));
    expect(listResp.status).toBe(200);
    expect((await listResp.json()).data).toHaveLength(1);

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'CHECKIN_002',
          message: 'Duplicate pointCode',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const dupResp = await POST(
      new Request('http://localhost:3000/api/tenant/reception-points', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          pointCode: 'lobby-01',
          pointName: 'Sảnh chính',
          qrMode: 'DYNAMIC',
          rotationSeconds: 60,
        }),
      })
    );
    expect(dupResp.status).toBe(409);
    const dupJson = await dupResp.json();
    expect(dupJson.message).toContain('Mã điểm tiếp đón đã tồn tại');
    expect(dupJson.message).not.toContain('CHECKIN_002');
  });

  it('rewrites relative checkInUrl to absolute /<tenantSlug>/check-in?token=... on GET /qr and POST /rotate-static-qr', async () => {
    const qrPayload = {
      success: true,
      data: {
        receptionPointId: 'rp-1',
        pointCode: 'LOBBY-01',
        pointName: 'Sảnh chính',
        qrMode: 'DYNAMIC',
        qrToken: 'tok-abc-123',
        checkInUrl: '/check-in?token=tok-abc-123',
        rotationSeconds: 60,
        remainingSeconds: 45,
      },
    };

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(qrPayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const qrResp = await GET_QR(
      new Request('http://localhost:3000/api/tenant/reception-points/rp-1/qr', {
        headers: {
          'x-forwarded-host': 'booking.nextturn.vn',
          'x-forwarded-proto': 'https',
        },
      }),
      { params: Promise.resolve({ id: 'rp-1' }) }
    );
    expect(qrResp.status).toBe(200);
    expect((await qrResp.json()).data.checkInUrl).toBe(
      'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-abc-123'
    );

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(qrPayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const rotateResp = await POST_ROTATE(
      new Request('http://localhost:3000/api/tenant/reception-points/rp-1/rotate-static-qr', {
        method: 'POST',
        headers: {
          origin: 'https://booking.nextturn.vn',
          'sec-fetch-site': 'same-origin',
          'x-forwarded-host': 'booking.nextturn.vn',
          'x-forwarded-proto': 'https',
        },
      }),
      { params: Promise.resolve({ id: 'rp-1' }) }
    );
    expect(rotateResp.status).toBe(200);
    expect((await rotateResp.json()).data.checkInUrl).toBe(
      'https://booking.nextturn.vn/pk-alpha/check-in?token=tok-abc-123'
    );
  });

  it('proxies PATCH /status cleanly', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 'rp-1',
            pointCode: 'LOBBY-01',
            pointName: 'Sảnh chính',
            qrMode: 'DYNAMIC',
            rotationSeconds: 60,
            status: 'INACTIVE',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const resp = await PATCH_STATUS(
      new Request('http://localhost:3000/api/tenant/reception-points/rp-1/status', {
        method: 'PATCH',
        headers: {
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ status: 'INACTIVE' }),
      }),
      { params: Promise.resolve({ id: 'rp-1' }) }
    );
    expect(resp.status).toBe(200);
    expect((await resp.json()).data.status).toBe('INACTIVE');
  });
});
