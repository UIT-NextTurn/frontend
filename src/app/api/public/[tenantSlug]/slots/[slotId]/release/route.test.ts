/** @jest-environment node */

import { POST } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';

function routeContext(
  tenantSlug: string,
  slotId: string
): { params: Promise<{ tenantSlug: string; slotId: string }> } {
  return { params: Promise.resolve({ tenantSlug, slotId }) };
}

function makeReleaseRequest(
  body: unknown,
  headers: Readonly<Record<string, string>> = {}
): Request {
  return new Request('http://localhost:3000/api/public/pk-alpha/slots/slot-1/release', {
    method: 'POST',
    headers: {
      origin: 'http://localhost:3000',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/public/[tenantSlug]/slots/[slotId]/release', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it('enforces CSRF and validates holdingToken', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    const csrfRes = await POST(
      makeReleaseRequest({ holdingToken: 'tok-1' }, { origin: 'https://attacker.example' }),
      routeContext('pk-alpha', 'slot-1')
    );
    expect(csrfRes.status).toBe(403);

    const missingTok = await POST(
      makeReleaseRequest({ holdingToken: '' }),
      routeContext('pk-alpha', 'slot-1')
    );
    expect(missingTok.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('releases the held slot via /api/v1/public/calendar/slots/{slotId}/release', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const response = await POST(
      makeReleaseRequest({ holdingToken: 'tok-123' }),
      routeContext('pk-alpha', 'slot-1')
    );

    expect(response.status).toBe(200);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/calendar/slots/slot-1/release`);
    expect(init?.body).toBe(JSON.stringify({ holdingToken: 'tok-123' }));
    expect(new Headers(init?.headers).get('x-tenant-code')).toBe('pk-alpha');

    await expect(response.json()).resolves.toEqual({
      success: true,
      data: { released: true },
    });
  });
});
