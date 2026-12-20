/** @jest-environment node */

import { TENANT_DUPLICATE_ERROR_MESSAGE } from '@/features/platform/registration.schema';

import { POST } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

function makeRegisterRequest(body: unknown): Request {
  return new Request('http://localhost:3000/api/register', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify(body),
  });
}

describe('POST /api/register', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('proxies registration, drops upstream status: 0 quirk, omits quotas, and returns 201 PENDING_APPROVAL', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 0,
          success: true,
          data: {
            id: 't-1',
            tenantCode: 'pk-sai-gon',
            tenantName: 'Phòng khám Sài Gòn',
            adminEmail: 'admin@saigonclinic.vn',
            phoneNumber: '0912345678',
            status: 'PENDING_APPROVAL',
          },
        }),
        { status: 201, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeRegisterRequest({
        tenantName: 'Phòng khám Sài Gòn',
        tenantCode: 'pk-sai-gon',
        adminEmail: 'admin@saigonclinic.vn',
        adminFullName: 'Trần Thị Mai',
        phoneNumber: '0912345678',
        logoUrl: 'https://cdn.example.vn/logo.png',
      })
    );

    expect(response.status).toBe(201);
    const [, init] = fetchSpy.mock.calls[0] ?? [];
    const sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sentBody).not.toHaveProperty('quotas');

    const json = (await response.json()) as Record<string, unknown>;
    expect(json).not.toHaveProperty('status');
    expect(json.success).toBe(true);
    expect((json.data as Record<string, unknown>).status).toBe('PENDING_APPROVAL');
  });

  it('rejects + in adminEmail, invalid tenantCode, invalid phone, and unsafe logoUrl before calling backend', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    const response = await POST(
      makeRegisterRequest({
        tenantName: 'PK',
        tenantCode: 'BAD_CODE',
        adminEmail: 'admin+alias@saigonclinic.vn',
        phoneNumber: '0912',
        logoUrl: 'javascript:alert(1)',
      })
    );

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
    const json = (await response.json()) as { data: Record<string, string> };
    expect(json.data.tenantCode).toBeTruthy();
    expect(json.data.adminEmail).toBeTruthy();
    expect(json.data.phoneNumber).toBeTruthy();
    expect(json.data.logoUrl).toBeTruthy();
  });

  it('maps 409 TENANT_010 to Vietnamese duplicate copy without exposing TENANT_010', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'TENANT_010',
          message: 'Duplicate tenantCode',
        }),
        { status: 409, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await POST(
      makeRegisterRequest({
        tenantName: 'Phòng khám Sài Gòn',
        tenantCode: 'pk-sai-gon',
        adminEmail: 'admin@saigonclinic.vn',
        phoneNumber: '0912345678',
      })
    );

    expect(response.status).toBe(409);
    const json = (await response.json()) as { message: string };
    expect(json.message).toBe(TENANT_DUPLICATE_ERROR_MESSAGE);
    expect(json.message).not.toContain('TENANT_010');
  });
});
