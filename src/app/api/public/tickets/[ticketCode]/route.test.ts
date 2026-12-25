/** @jest-environment node */

import { GET } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';

function readHeaders(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

function routeContext(ticketCode: string): { params: Promise<{ ticketCode: string }> } {
  return { params: Promise.resolve({ ticketCode }) };
}

function snapshotRequest(ticketCode: string, tenantCode: string | null = 'shop-b'): Request {
  const search = tenantCode === null ? '' : `?tenantCode=${encodeURIComponent(tenantCode)}`;
  return new Request(
    `${LOCAL_ORIGIN}/api/public/tickets/${encodeURIComponent(ticketCode)}${search}`
  );
}

describe('GET /api/public/tickets/[ticketCode]', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('proxies the public snapshot with the tenant code, strips PII, and returns JSON no-store', async () => {
    const body = {
      success: true,
      data: {
        ticketCode: 'A-001',
        status: 'WAITING',
        peopleAheadCount: 2,
        customerName: 'Nguyễn Văn A',
        customerPhone: '0901234567',
        providerId: 'prov-1',
        providerName: 'Bác sĩ Lan',
        counterStaffId: 'staff-1',
        counterStaffName: 'Nhân viên B',
      },
    };
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await GET(snapshotRequest('A-001'), routeContext('A-001'));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/tickets/A-001?tenantCode=shop-b`);
    expect(init?.method).toBe('GET');
    expect(init?.cache).toBe('no-store');
    expect(init?.credentials).toBe('omit');

    const headers = readHeaders(init);
    expect(headers.get('accept')).toBe('application/json');
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('cookie')).toBeNull();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const json = (await response.json()) as { success: boolean; data: Record<string, unknown> };
    expect(json.success).toBe(true);
    expect(json.data.ticketCode).toBe('A-001');
    expect(json.data.status).toBe('WAITING');
    expect(json.data.peopleAheadCount).toBe(2);
    expect(json.data).not.toHaveProperty('customerName');
    expect(json.data).not.toHaveProperty('customerPhone');
    expect(json.data).not.toHaveProperty('providerId');
    expect(json.data).not.toHaveProperty('providerName');
    expect(json.data).not.toHaveProperty('counterStaffId');
    expect(json.data).not.toHaveProperty('counterStaffName');
  });

  it('encodes the decoded route parameter as one backend path segment', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { ticketCode: 'A 001', status: 'WAITING' } }),
          { status: 200 }
        )
      );

    await GET(snapshotRequest('A 001'), routeContext('A 001'));

    const [url] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/tickets/A%20001?tenantCode=shop-b`);
  });

  it.each(['', 'AB', 'SHOP-B', 'shop b', 'shop_b'])(
    'rejects the invalid tenant code %p before any backend call',
    async (tenantCode) => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await GET(snapshotRequest('A-001', tenantCode), routeContext('A-001'));

      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        errorCode: 'SYS_002',
      });
    }
  );

  it('rejects a missing tenant code before any backend call', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await GET(snapshotRequest('A-001', null), routeContext('A-001'));

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects a blank ticket code before any backend call', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await GET(snapshotRequest('A-001'), routeContext('   '));

    expect(response.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 503 when the backend URL is not configured', async () => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: '' };
    const fetchSpy = jest.spyOn(global, 'fetch');

    const response = await GET(snapshotRequest('A-001'), routeContext('A-001'));

    expect(response.status).toBe(503);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns 503 without ticket data when the backend is unreachable', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('connect ECONNREFUSED'));

    const response = await GET(snapshotRequest('A-001'), routeContext('A-001'));

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_001',
    });
  });

  it('maps an upstream not-found envelope without echoing the raw upstream body', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'TICKET_003',
          message: 'Raw backend detail that must not surface verbatim.',
        }),
        { status: 404, headers: { 'content-type': 'application/json' } }
      )
    );

    const response = await GET(snapshotRequest('A-001'), routeContext('A-001'));

    expect(response.status).toBe(404);
    const body = (await response.json()) as { message: string };
    expect(body.message).toBe('Không tìm thấy dữ liệu yêu cầu.');
  });

  it('returns 502 when the upstream body is not JSON', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 200 }));

    const response = await GET(snapshotRequest('A-001'), routeContext('A-001'));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      errorCode: 'SYS_001',
    });
  });

  it('forwards optional X-Ticket-Access-Token header to backend when presented', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            ticketCode: 'A-001',
            status: 'COMPLETED',
            feedbackToken: 'fb-authorized-123',
            appointmentCode: 'NT-2026-0001',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const request = new Request(`${LOCAL_ORIGIN}/api/public/tickets/A-001?tenantCode=shop-b`, {
      headers: { 'X-Ticket-Access-Token': 'NTTK.valid.signature' },
    });

    const response = await GET(request, routeContext('A-001'));

    expect(response.status).toBe(200);
    const [, init] = fetchSpy.mock.calls[0] ?? [];
    const headers = readHeaders(init);
    expect(headers.get('x-ticket-access-token')).toBe('NTTK.valid.signature');
    expect(headers.get('authorization')).toBeNull();
    const json = (await response.json()) as { success: boolean; data: Record<string, unknown> };
    expect(json.data.feedbackToken).toBe('fb-authorized-123');
    expect(json.data.appointmentCode).toBe('NT-2026-0001');
  });
});
