import {
  DEFAULT_TENANT_DASHBOARD_LOGIN_PATH,
  TENANT_DASHBOARD_BOOTSTRAP_PATH,
  TENANT_DASHBOARD_STREAM_EVENT_NAMES,
  TENANT_DASHBOARD_STREAM_PATH,
  bootstrapTenantDashboardStream,
  createTenantDashboardRecoveryPolicy,
  type TenantDashboardBootstrapResult,
} from './tenant-dashboard-stream';

describe('bootstrapTenantDashboardStream', () => {
  it('posts to the same-origin BFF bootstrap with cookies and no cached body', async () => {
    const fetchMock = jest.fn().mockResolvedValue(new Response(null, { status: 204 }));

    const result = await bootstrapTenantDashboardStream(fetchMock);

    expect(result).toEqual({ outcome: 'ready' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(TENANT_DASHBOARD_BOOTSTRAP_PATH);
    expect(init).toMatchObject({
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    expect(new Headers(init?.headers).get('accept')).toBe('application/json');
    expect(init?.body).toBeUndefined();
  });
});

describe('tenant dashboard stream constants', () => {
  it('targets the same-origin Tenant Dashboard stream and defaults login to /login', () => {
    expect(TENANT_DASHBOARD_STREAM_PATH).toBe('/api/v1/dashboard/overview/stream');
    expect(DEFAULT_TENANT_DASHBOARD_LOGIN_PATH).toBe('/login');
    expect(TENANT_DASHBOARD_STREAM_EVENT_NAMES).toContain('INITIAL_SNAPSHOT');
  });
});

describe('bootstrapTenantDashboardStream classification', () => {
  it.each([
    { status: 200, expected: { outcome: 'ready' } },
    { status: 204, expected: { outcome: 'ready' } },
    { status: 401, expected: { outcome: 'unauthorized' } },
    { status: 400, expected: { outcome: 'rejected' } },
    { status: 403, expected: { outcome: 'rejected' } },
    { status: 404, expected: { outcome: 'rejected' } },
    { status: 409, expected: { outcome: 'rejected' } },
    { status: 418, expected: { outcome: 'rejected' } },
    { status: 429, expected: { outcome: 'rate-limited' } },
    { status: 500, expected: { outcome: 'unavailable', status: 500 } },
    { status: 503, expected: { outcome: 'unavailable', status: 503 } },
  ])('classifies HTTP $status as $expected.outcome', async ({ status, expected }) => {
    const fetchMock = jest.fn().mockResolvedValue(new Response(null, { status }));

    await expect(bootstrapTenantDashboardStream(fetchMock)).resolves.toEqual(expected);
  });

  it('classifies a network failure as unavailable without a status', async () => {
    const fetchMock = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(bootstrapTenantDashboardStream(fetchMock)).resolves.toEqual({
      outcome: 'unavailable',
    });
  });
});

describe('createTenantDashboardRecoveryPolicy', () => {
  function createHarness(
    result: TenantDashboardBootstrapResult,
    options: { loginPath?: string } = {}
  ) {
    const bootstrap = jest.fn().mockResolvedValue(result);
    const navigate = jest.fn();
    const policy = createTenantDashboardRecoveryPolicy({
      bootstrap,
      navigate,
      ...options,
    });

    return { bootstrap, navigate, policy };
  }

  it('reopens a cold-start stream after a successful bootstrap', async () => {
    const { bootstrap, navigate, policy } = createHarness({ outcome: 'ready' });

    await expect(
      policy.onClosed({ closedCount: 1, cursor: null, url: TENANT_DASHBOARD_STREAM_PATH })
    ).resolves.toEqual({ action: 'reconnect', delayMs: 0 });
    expect(bootstrap).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('routes 401 to the default /login without retrying', async () => {
    const { bootstrap, navigate, policy } = createHarness({ outcome: 'unauthorized' });

    await expect(
      policy.onClosed({ closedCount: 1, cursor: null, url: TENANT_DASHBOARD_STREAM_PATH })
    ).resolves.toEqual({ action: 'lost' });
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/login');
    expect(bootstrap).toHaveBeenCalledTimes(1);
  });

  it('honours a configured loginPath', async () => {
    const { navigate, policy } = createHarness(
      { outcome: 'unauthorized' },
      { loginPath: '/pk-alpha/login' }
    );

    await policy.onClosed({ closedCount: 1, cursor: null, url: TENANT_DASHBOARD_STREAM_PATH });

    expect(navigate).toHaveBeenCalledWith('/pk-alpha/login');
  });

  it.each([
    { result: { outcome: 'rejected' } as const, label: '403 and other non-429 4XX' },
    { result: { outcome: 'rate-limited' } as const, label: '429 without retry' },
    { result: { outcome: 'unavailable' } as const, label: 'network or 5XX' },
  ])('settles $label to lost without navigating or retrying', async ({ result }) => {
    const { bootstrap, navigate, policy } = createHarness(result);

    await expect(
      policy.onClosed({ closedCount: 1, cursor: null, url: TENANT_DASHBOARD_STREAM_PATH })
    ).resolves.toEqual({ action: 'lost' });
    expect(bootstrap).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });
});
