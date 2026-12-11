/** @jest-environment node */

import { resetDefaultRateLimitStore } from '@/lib/bff/rate-limit';

import { GET, POST } from './route';

const BACKEND_ORIGIN = 'http://backend.internal:8080';
const LOCAL_ORIGIN = 'http://localhost:3000';
const TOKEN = 'AbC_123-xyz';

interface RouteParams {
  tenantSlug: string;
  token: string;
}

function context(params: RouteParams): { params: Promise<RouteParams> } {
  return { params: Promise.resolve(params) };
}

function getRequest(): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/pk-alpha/feedback/${TOKEN}`);
}

function postRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${LOCAL_ORIGIN}/api/public/pk-alpha/feedback/${TOKEN}`, {
    method: 'POST',
    headers: {
      origin: LOCAL_ORIGIN,
      'sec-fetch-site': 'same-origin',
      'Content-Type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function readHeaders(init: RequestInit | undefined): Headers {
  return new Headers(init?.headers);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('feedback BFF route', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: BACKEND_ORIGIN };
    resetDefaultRateLimitStore();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetDefaultRateLimitStore();
    jest.restoreAllMocks();
  });

  describe('GET', () => {
    it('proxies the form with the tenant code and no credentials', async () => {
      const body = {
        success: true,
        data: { ticketCode: 'A-042', serviceName: 'Khám tổng quát' },
      };
      const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse(body));

      const response = await GET(getRequest(), context({ tenantSlug: 'pk-alpha', token: TOKEN }));

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/feedback/${TOKEN}`);
      expect(init?.method).toBe('GET');
      expect(init?.cache).toBe('no-store');
      expect(init?.credentials).toBe('omit');

      const headers = readHeaders(init);
      expect(headers.get('x-tenant-code')).toBe('pk-alpha');
      expect(headers.get('accept')).toBe('application/json');
      expect(headers.get('authorization')).toBeNull();
      expect(headers.get('cookie')).toBeNull();

      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      await expect(response.json()).resolves.toEqual(body);
    });

    it('rejects an invalid tenant slug before any backend call', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await GET(getRequest(), context({ tenantSlug: 'PK-ALPHA', token: TOKEN }));

      expect(response.status).toBe(400);
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(fetchSpy).not.toHaveBeenCalled();
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_002' });
    });

    it.each(['', 'has space', 'bad/token', 'a'.repeat(513)])(
      'rejects the invalid token %p without echoing it',
      async (token) => {
        const fetchSpy = jest.spyOn(global, 'fetch');

        const response = await GET(getRequest(), context({ tenantSlug: 'pk-alpha', token }));

        expect(response.status).toBe(400);
        expect(fetchSpy).not.toHaveBeenCalled();
        const body = (await response.json()) as { message: string };
        if (token.length > 0) {
          expect(body.message).not.toContain(token);
        }
        expect(body.message).not.toContain('FEEDBACK_');
      }
    );

    it('returns 503 when the backend URL is not configured', async () => {
      process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: '' };
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await GET(getRequest(), context({ tenantSlug: 'pk-alpha', token: TOKEN }));

      expect(response.status).toBe(503);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('returns 503 when the backend is unreachable', async () => {
      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED'));

      const response = await GET(getRequest(), context({ tenantSlug: 'pk-alpha', token: TOKEN }));

      expect(response.status).toBe(503);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });
    });

    it.each([
      ['FEEDBACK_002', 410],
      ['FEEDBACK_003', 409],
      ['FEEDBACK_005', 409],
    ])('maps %s without exposing the raw code in the message', async (errorCode, status) => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          jsonResponse({ success: false, errorCode, message: 'raw backend detail' }, status)
        );

      const response = await GET(getRequest(), context({ tenantSlug: 'pk-alpha', token: TOKEN }));

      expect(response.status).toBe(status);
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      const body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe(errorCode);
      expect(body.message).not.toContain(errorCode);
      expect(body.message).not.toContain('raw backend detail');
    });

    it('returns 502 when the upstream body is not JSON', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(new Response('<html>bad gateway</html>', { status: 200 }));

      const response = await GET(getRequest(), context({ tenantSlug: 'pk-alpha', token: TOKEN }));

      expect(response.status).toBe(502);
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_001' });
    });

    it('never logs the feedback token', async () => {
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ success: true, data: { ticketCode: 'A-1' } }));

      const response = await GET(getRequest(), context({ tenantSlug: 'pk-alpha', token: TOKEN }));

      expect(await response.text()).not.toContain(TOKEN);
      expect(logSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });

  describe('POST', () => {
    it('rejects CSRF violations before contacting the backend', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await POST(
        postRequest({ ratingScore: 5 }, { origin: 'https://attacker.example' }),
        context({ tenantSlug: 'pk-alpha', token: TOKEN })
      );

      expect(response.status).toBe(403);
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('enforces per-IP rate limiting on POST submissions', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockImplementation(async () => jsonResponse({ success: true, data: { id: 'fb-1' } }, 201));

      let lastResponse: Response | null = null;
      for (let attempt = 0; attempt < 21; attempt += 1) {
        lastResponse = await POST(
          postRequest({ ratingScore: 5 }, { 'x-forwarded-for': '203.0.113.50' }),
          context({ tenantSlug: 'pk-alpha', token: TOKEN })
        );
      }

      expect(lastResponse?.status).toBe(429);
      expect(lastResponse?.headers.get('referrer-policy')).toBe('no-referrer');
      expect(lastResponse?.headers.get('retry-after')).toMatch(/^\d+$/);
    });

    it('forwards the validated rating and returns the backend status', async () => {
      const upstreamBody = { success: true, data: { id: 'fb-1', ratingScore: 4 } };
      const fetchSpy = jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse(upstreamBody, 201));

      const response = await POST(
        postRequest({
          ratingScore: 4,
          criteriaRatings: { 'Thái độ phục vụ': 4 },
          comment: 'Rất tốt',
        }),
        context({ tenantSlug: 'pk-alpha', token: TOKEN })
      );

      const [url, init] = fetchSpy.mock.calls[0] ?? [];
      expect(url).toBe(`${BACKEND_ORIGIN}/api/v1/public/feedback/${TOKEN}`);
      expect(init?.method).toBe('POST');
      const headers = readHeaders(init);
      expect(headers.get('x-tenant-code')).toBe('pk-alpha');
      expect(headers.get('content-type')).toBe('application/json');
      expect(JSON.parse(String(init?.body))).toEqual({
        ratingScore: 4,
        criteriaRatings: { 'Thái độ phục vụ': 4 },
        comment: 'Rất tốt',
      });

      expect(response.status).toBe(201);
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      await expect(response.json()).resolves.toEqual(upstreamBody);
    });

    it.each([
      ['a missing rating', {}],
      ['a rating below one', { ratingScore: 0 }],
      ['a rating above five', { ratingScore: 6 }],
      ['a fractional rating', { ratingScore: 3.5 }],
      ['an over-length comment', { ratingScore: 5, comment: 'a'.repeat(501) }],
    ])('rejects %s before any backend call', async (label, body) => {
      void label;
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await POST(
        postRequest(body),
        context({ tenantSlug: 'pk-alpha', token: TOKEN })
      );

      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
      await expect(response.json()).resolves.toMatchObject({ errorCode: 'SYS_002' });
    });

    it('rejects malformed JSON', async () => {
      const fetchSpy = jest.spyOn(global, 'fetch');

      const response = await POST(
        postRequest('{not json'),
        context({ tenantSlug: 'pk-alpha', token: TOKEN })
      );

      expect(response.status).toBe(400);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('maps an already-submitted failure', async () => {
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ success: false, errorCode: 'FEEDBACK_003' }, 409));

      const response = await POST(
        postRequest({ ratingScore: 5 }),
        context({ tenantSlug: 'pk-alpha', token: TOKEN })
      );

      expect(response.status).toBe(409);
      const body = (await response.json()) as { errorCode: string; message: string };
      expect(body.errorCode).toBe('FEEDBACK_003');
      expect(body.message).not.toContain('FEEDBACK_003');
    });

    it('returns 503 when the backend is unreachable', async () => {
      jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('ECONNREFUSED'));

      const response = await POST(
        postRequest({ ratingScore: 5 }),
        context({ tenantSlug: 'pk-alpha', token: TOKEN })
      );

      expect(response.status).toBe(503);
    });
  });
});
