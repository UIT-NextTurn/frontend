/** @jest-environment node */

import { resetTenantTimeZoneCache, resolveTenantTimeZone } from './tenant-timezone';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('resolveTenantTimeZone', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, NEXTTURN_BACKEND_URL: 'http://backend.test' };
    resetTenantTimeZoneCache();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetTenantTimeZoneCache();
    jest.restoreAllMocks();
  });

  it('fetches and caches per-Tenant timeZone for 60 seconds and refreshes after TTL expiry', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { timeZone: 'America/Los_Angeles' } })
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { timeZone: 'Asia/Ho_Chi_Minh' } })
      );

    const t0 = Date.parse('2026-12-24T18:00:00Z');
    await expect(resolveTenantTimeZone('pk-la', t0)).resolves.toBe('America/Los_Angeles');
    // Cache hit within 60s TTL makes no additional fetch.
    await expect(resolveTenantTimeZone('pk-la', t0 + 59_999)).resolves.toBe('America/Los_Angeles');
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('http://backend.test/api/v1/public/calendar/settings');
    expect(new Headers(init?.headers).get('x-tenant-code')).toBe('pk-la');

    // After 60s TTL expires, fetches again.
    await expect(resolveTenantTimeZone('pk-la', t0 + 60_000)).resolves.toBe('Asia/Ho_Chi_Minh');
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('falls back deterministically to UTC on upstream failure, malformed payload, or invalid timezone', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(jsonResponse({ success: false }, 503))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { timeZone: 'Invalid/Zone' } }));

    const t0 = Date.parse('2026-12-24T18:00:00Z');
    await expect(resolveTenantTimeZone('pk-err', t0)).resolves.toBe('UTC');
    await expect(resolveTenantTimeZone('pk-503', t0)).resolves.toBe('UTC');
    await expect(resolveTenantTimeZone('pk-invalid', t0)).resolves.toBe('UTC');
    expect(fetchSpy).toHaveBeenCalledTimes(3);

    // Invalid timezone was normalized to UTC and cached.
    await expect(resolveTenantTimeZone('pk-invalid', t0 + 1_000)).resolves.toBe('UTC');
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it('returns UTC without fetching when tenantCode is blank or backend URL is unconfigured', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');
    await expect(resolveTenantTimeZone('   ')).resolves.toBe('UTC');

    delete process.env.NEXTTURN_BACKEND_URL;
    await expect(resolveTenantTimeZone('pk-alpha')).resolves.toBe('UTC');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
