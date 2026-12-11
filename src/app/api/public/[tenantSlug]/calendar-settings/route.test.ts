/** @jest-environment node */

import { GET } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';

function routeContext(tenantSlug: string): { params: Promise<{ tenantSlug: string }> } {
  return { params: Promise.resolve({ tenantSlug }) };
}

function settingsRequest(tenantSlug = 'pk-alpha'): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/${tenantSlug}/calendar-settings`);
}

function readHeaders(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

const backendPayload = {
  timestamp: '2026-11-15 15:30:00',
  status: 200,
  success: true,
  message: 'Lấy chính sách đặt hẹn cơ sở thành công',
  data: {
    id: 'tenant-settings-default',
    minLeadTimeHours: 2,
    maxAdvanceBookingDays: 30,
    cancellationDeadlineHours: 12,
    specialistSelectionMode: 'NONE',
    updatedAt: '2026-11-15 15:30:00',
  },
};

describe('GET /api/public/[tenantSlug]/calendar-settings', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('proxies the public booking policy with a server-derived tenant header', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(backendPayload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(settingsRequest(), routeContext('pk-alpha'));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/calendar/settings`);
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(init?.credentials).toBe('omit');

    const headers = readHeaders(init);
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.get('x-tenant-code')).toBe('pk-alpha');
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('cookie')).toBeNull();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('returns only the policy numbers used by the banner', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(backendPayload), { status: 200 }));

    const response = await GET(settingsRequest(), routeContext('pk-alpha'));
    const body = (await response.json()) as { success: boolean; data: Record<string, unknown> };

    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toEqual({
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 30,
      cancellationDeadlineHours: 12,
    });
    expect(Object.keys(body.data).sort()).toEqual([
      'cancellationDeadlineHours',
      'maxAdvanceBookingDays',
      'minLeadTimeHours',
    ]);
  });

  it.each(['', 'AB', 'PK-ALPHA', 'pk alpha', 'pk_alpha'])(
    'rejects the invalid tenant slug %p before any backend call',
    async (tenantSlug) => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await GET(settingsRequest(tenantSlug), routeContext(tenantSlug));

      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
      });
    }
  );

  it('returns 503 when the backend URL is not configured', async () => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: '' };
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await GET(settingsRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(503);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 503 when the backend is unreachable', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    const response = await GET(settingsRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_001',
    });
  });

  it('maps an upstream failure without echoing the raw backend message', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SYS_002',
          message: 'Raw backend detail that must not surface verbatim.',
        }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(settingsRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(400);
    const body = (await response.json()) as { message: string };
    expect(body.message).toBe(
      'Dữ liệu gửi lên không hợp lệ. Vui lòng kiểm tra lại các trường được đánh dấu.'
    );
    expect(body.message).not.toContain('Raw backend');
  });

  it('returns 502 when the upstream body is not JSON', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 200 }));

    const response = await GET(settingsRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_001',
    });
  });

  it('returns 502 when the upstream policy does not match the contract', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { minLeadTimeHours: 2 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(settingsRequest(), routeContext('pk-alpha'));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_001',
      message: 'Phản hồi chính sách đặt hẹn không hợp lệ. Vui lòng thử lại sau.',
    });
  });
});
