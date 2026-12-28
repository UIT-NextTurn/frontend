const mockNotifyPortalSessionExpired = jest.fn();

jest.mock('@/features/auth/portal-session-guard', () => ({
  notifyPortalSessionExpired: () => mockNotifyPortalSessionExpired(),
}));

import {
  TENANT_DASHBOARD_BOOTSTRAP_PATH,
  TENANT_DASHBOARD_STREAM_EVENT_NAMES,
  TENANT_DASHBOARD_STREAM_PATH,
  bootstrapTenantDashboardStream,
  clampTenantDashboardRetryAfter,
  createTenantDashboardRecoveryPolicy,
  type TenantDashboardBootstrapResult,
} from './overview-stream';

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
  it('targets the same-origin Tenant Dashboard stream and includes INITIAL_SNAPSHOT', () => {
    expect(TENANT_DASHBOARD_STREAM_PATH).toBe('/api/v1/dashboard/overview/stream');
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
    { status: 429, expected: { outcome: 'rate-limited', retryAfterMs: 5_000 } },
    { status: 500, expected: { outcome: 'unavailable', status: 500 } },
    { status: 503, expected: { outcome: 'unavailable', status: 503 } },
  ])('classifies HTTP $status as $expected.outcome', async ({ status, expected }) => {
    const fetchMock = jest.fn().mockResolvedValue(new Response(null, { status }));

    await expect(bootstrapTenantDashboardStream(fetchMock)).resolves.toEqual(expected);
  });

  it('reads and clamps Retry-After on a 429 response', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(new Response(null, { status: 429, headers: { 'Retry-After': '12' } }));

    await expect(bootstrapTenantDashboardStream(fetchMock)).resolves.toEqual({
      outcome: 'rate-limited',
      retryAfterMs: 12_000,
    });
  });

  it('clamps an oversized Retry-After on a 429 response', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(new Response(null, { status: 429, headers: { 'Retry-After': '600' } }));

    await expect(bootstrapTenantDashboardStream(fetchMock)).resolves.toEqual({
      outcome: 'rate-limited',
      retryAfterMs: 60_000,
    });
  });

  it('falls back to the five-second minimum when Retry-After is absent', async () => {
    const fetchMock = jest.fn().mockResolvedValue(new Response(null, { status: 429 }));

    await expect(bootstrapTenantDashboardStream(fetchMock)).resolves.toEqual({
      outcome: 'rate-limited',
      retryAfterMs: 5_000,
    });
  });

  it('classifies a network failure as unavailable without a status', async () => {
    const fetchMock = jest.fn().mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(bootstrapTenantDashboardStream(fetchMock)).resolves.toEqual({
      outcome: 'unavailable',
    });
  });
});

describe('clampTenantDashboardRetryAfter', () => {
  it.each([
    { value: null, expected: 5_000, label: 'missing header' },
    { value: '', expected: 5_000, label: 'an empty header' },
    { value: '5', expected: 5_000, label: 'the backend minimum' },
    { value: '1', expected: 5_000, label: 'a value below the minimum' },
    { value: '12', expected: 12_000, label: 'a value inside the range' },
    { value: '60', expected: 60_000, label: 'the maximum' },
    { value: '120', expected: 60_000, label: 'a value above the maximum' },
    { value: 'not-a-number', expected: 5_000, label: 'a malformed value' },
  ])('clamps $label to $expected ms', ({ value, expected }) => {
    expect(clampTenantDashboardRetryAfter(value, 1_000_000)).toBe(expected);
  });

  it('accepts an HTTP date within the clamp range', () => {
    const now = Date.parse('2026-12-11T00:00:00Z');
    const header = new Date(now + 30_000).toUTCString();

    expect(clampTenantDashboardRetryAfter(header, now)).toBe(30_000);
  });

  it('clamps an HTTP date in the past to the minimum', () => {
    const now = Date.parse('2026-12-11T00:00:00Z');
    const header = new Date(now - 10_000).toUTCString();

    expect(clampTenantDashboardRetryAfter(header, now)).toBe(5_000);
  });
});

describe('createTenantDashboardRecoveryPolicy', () => {
  const CLOSED_CONTEXT = {
    closedCount: 1,
    cursor: null,
    url: TENANT_DASHBOARD_STREAM_PATH,
  };

  function createHarness(bootstrap: jest.Mock, options: { onUnauthorized?: () => void } = {}) {
    const onUnauthorized = options.onUnauthorized ?? jest.fn();
    const onReconnectReady = jest.fn();
    const policy = createTenantDashboardRecoveryPolicy({
      bootstrap,
      onUnauthorized,
      onReconnectReady,
    });

    return { bootstrap, onUnauthorized, onReconnectReady, policy };
  }

  function createDeferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
    let settle: ((value: T) => void) | null = null;
    const promise = new Promise<T>((resolve) => {
      settle = resolve;
    });

    return {
      promise,
      resolve: (value: T) => settle?.(value),
    };
  }

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reopens a cold-start stream after a successful bootstrap', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });
    const { onUnauthorized, policy } = createHarness(bootstrap);

    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({
      action: 'reconnect',
      delayMs: 0,
    });
    expect(bootstrap).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('invokes onUnauthorized on 401 and halts without retrying', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unauthorized' });
    const { onUnauthorized, policy } = createHarness(bootstrap);

    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({ action: 'lost' });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(bootstrap).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(60_000);
    expect(bootstrap).toHaveBeenCalledTimes(1);
  });

  it('notifies PortalSessionGuard by default on 401 when no override is supplied', async () => {
    mockNotifyPortalSessionExpired.mockClear();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unauthorized' });
    const policy = createTenantDashboardRecoveryPolicy({ bootstrap });

    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({ action: 'lost' });
    expect(mockNotifyPortalSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('settles 403 and other non-429 4XX to lost without automatic recovery', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'rejected' });
    const { onUnauthorized, policy } = createHarness(bootstrap);

    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({ action: 'lost' });
    expect(bootstrap).toHaveBeenCalledTimes(1);
    expect(onUnauthorized).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(60_000);
    expect(bootstrap).toHaveBeenCalledTimes(1);

    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({ action: 'lost' });
    expect(bootstrap).toHaveBeenCalledTimes(1);
  });

  it('honours a clamped Retry-After and retries a 429 once per cycle', async () => {
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'rate-limited', retryAfterMs: 7_000 })
      .mockResolvedValueOnce({ outcome: 'ready' });
    const { onUnauthorized, policy } = createHarness(bootstrap);

    const decision = policy.onClosed(CLOSED_CONTEXT);
    await jest.advanceTimersByTimeAsync(6_999);
    expect(bootstrap).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1);
    await expect(decision).resolves.toEqual({ action: 'reconnect', delayMs: 0 });
    expect(bootstrap).toHaveBeenCalledTimes(2);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('uses the five-second minimum when a 429 carries no Retry-After hint', async () => {
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'rate-limited' })
      .mockResolvedValueOnce({ outcome: 'ready' });
    const { policy } = createHarness(bootstrap);

    const decision = policy.onClosed(CLOSED_CONTEXT);
    await jest.advanceTimersByTimeAsync(4_999);
    expect(bootstrap).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1);
    await expect(decision).resolves.toEqual({ action: 'reconnect', delayMs: 0 });
    expect(bootstrap).toHaveBeenCalledTimes(2);
  });

  it('exhausts a cycle on a repeated 429 and spaces the next cycle by 60 seconds', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'rate-limited' });
    const { policy } = createHarness(bootstrap);

    const firstCycle = policy.onClosed(CLOSED_CONTEXT);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(firstCycle).resolves.toEqual({ action: 'lost' });
    expect(bootstrap).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(59_999);
    expect(bootstrap).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(1);
    expect(bootstrap).toHaveBeenCalledTimes(3);
  });

  it('runs an initial attempt plus 1 s, 2 s, and 4 s retries on network or 5XX failures', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unavailable' });
    const { policy } = createHarness(bootstrap);

    const decision = policy.onClosed(CLOSED_CONTEXT);

    await jest.advanceTimersByTimeAsync(999);
    expect(bootstrap).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1);
    expect(bootstrap).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(2_000);
    expect(bootstrap).toHaveBeenCalledTimes(3);

    await jest.advanceTimersByTimeAsync(4_000);
    await expect(decision).resolves.toEqual({ action: 'lost' });
    expect(bootstrap).toHaveBeenCalledTimes(4);
  });

  it('treats a thrown bootstrap as a network failure and retries it', async () => {
    const bootstrap = jest
      .fn()
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValueOnce({ outcome: 'ready' });
    const { policy } = createHarness(bootstrap);

    const decision = policy.onClosed(CLOSED_CONTEXT);
    await jest.advanceTimersByTimeAsync(1_000);

    await expect(decision).resolves.toEqual({ action: 'reconnect', delayMs: 0 });
    expect(bootstrap).toHaveBeenCalledTimes(2);
  });

  it('executes at most three automatic cycles and then requires manual recovery', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'rate-limited' });
    const { policy } = createHarness(bootstrap);

    const firstCycle = policy.onClosed(CLOSED_CONTEXT);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(firstCycle).resolves.toEqual({ action: 'lost' });
    expect(bootstrap).toHaveBeenCalledTimes(2);

    await jest.advanceTimersByTimeAsync(60_000);
    expect(bootstrap).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(5_000);
    expect(bootstrap).toHaveBeenCalledTimes(4);

    await jest.advanceTimersByTimeAsync(60_000);
    expect(bootstrap).toHaveBeenCalledTimes(5);
    await jest.advanceTimersByTimeAsync(5_000);
    expect(bootstrap).toHaveBeenCalledTimes(6);

    await jest.advanceTimersByTimeAsync(180_000);
    expect(bootstrap).toHaveBeenCalledTimes(6);

    bootstrap.mockResolvedValue({ outcome: 'ready' });
    await expect(policy.refresh()).resolves.toEqual({ outcome: 'ready' });
    expect(bootstrap).toHaveBeenCalledTimes(7);
  });

  it('resets the cycle counter and cancels the pending 60 s timer on open', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unavailable' });
    const { policy } = createHarness(bootstrap);

    const start = policy.start();
    await jest.advanceTimersByTimeAsync(1_000 + 2_000 + 4_000);
    await expect(start).resolves.toEqual({ outcome: 'exhausted' });
    expect(bootstrap).toHaveBeenCalledTimes(4);

    policy.onOpen();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(bootstrap).toHaveBeenCalledTimes(4);

    bootstrap.mockResolvedValue({ outcome: 'ready' });
    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({
      action: 'reconnect',
      delayMs: 0,
    });
  });

  it('starts the first cycle, reports exhaustion, and reconnects on a later automatic success', async () => {
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'ready' });
    const { onReconnectReady, policy } = createHarness(bootstrap);

    const start = policy.start();
    await jest.advanceTimersByTimeAsync(7_000);
    await expect(start).resolves.toEqual({ outcome: 'exhausted' });
    expect(onReconnectReady).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(60_000);
    expect(bootstrap).toHaveBeenCalledTimes(5);
    expect(onReconnectReady).toHaveBeenCalledTimes(1);
  });

  it('manual refresh cancels a pending 60 s timer and starts a fresh cycle', async () => {
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'ready' });
    const { policy } = createHarness(bootstrap);

    const start = policy.start();
    await jest.advanceTimersByTimeAsync(7_000);
    await expect(start).resolves.toEqual({ outcome: 'exhausted' });
    expect(bootstrap).toHaveBeenCalledTimes(4);

    await expect(policy.refresh()).resolves.toEqual({ outcome: 'ready' });
    expect(bootstrap).toHaveBeenCalledTimes(5);

    await jest.advanceTimersByTimeAsync(120_000);
    expect(bootstrap).toHaveBeenCalledTimes(5);
  });

  it('ignores a stale in-flight bootstrap completion after refresh', async () => {
    const stale = createDeferred<TenantDashboardBootstrapResult>();
    const fresh = createDeferred<TenantDashboardBootstrapResult>();
    const bootstrap = jest
      .fn()
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(fresh.promise);
    const { onUnauthorized, policy } = createHarness(bootstrap);

    const staleRecovery = policy.onClosed(CLOSED_CONTEXT);
    const refresh = policy.refresh();

    stale.resolve({ outcome: 'unauthorized' });
    await expect(staleRecovery).resolves.toEqual({ action: 'lost' });
    expect(onUnauthorized).not.toHaveBeenCalled();

    fresh.resolve({ outcome: 'ready' });
    await expect(refresh).resolves.toEqual({ outcome: 'ready' });

    await jest.advanceTimersByTimeAsync(60_000);
    expect(bootstrap).toHaveBeenCalledTimes(2);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('ignores a stale automatic-cycle completion after a newer open', async () => {
    const auto = createDeferred<TenantDashboardBootstrapResult>();
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockReturnValueOnce(auto.promise);
    const { onUnauthorized, policy } = createHarness(bootstrap);

    const start = policy.start();
    await jest.advanceTimersByTimeAsync(7_000);
    await expect(start).resolves.toEqual({ outcome: 'exhausted' });

    await jest.advanceTimersByTimeAsync(60_000);
    expect(bootstrap).toHaveBeenCalledTimes(5);

    policy.onOpen();
    auto.resolve({ outcome: 'unauthorized' });
    await jest.advanceTimersByTimeAsync(0);

    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('settles to lost and waits 60 s when a rebootstrapped source closes before opening', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });
    const { policy } = createHarness(bootstrap);

    await expect(policy.start()).resolves.toEqual({ outcome: 'ready' });
    expect(bootstrap).toHaveBeenCalledTimes(1);

    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({ action: 'lost' });
    expect(bootstrap).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(60_000);
    expect(bootstrap).toHaveBeenCalledTimes(2);
  });

  it.each([
    { outcome: 'unauthorized' as const, expectsUnauthorized: true },
    { outcome: 'rejected' as const, expectsUnauthorized: false },
  ])(
    'settles a first-cycle $outcome without scheduling automatic recovery',
    async ({ outcome, expectsUnauthorized }) => {
      const bootstrap = jest.fn().mockResolvedValue({ outcome });
      const { onUnauthorized, policy } = createHarness(bootstrap);

      await expect(policy.start()).resolves.toEqual({ outcome });
      expect(onUnauthorized).toHaveBeenCalledTimes(expectsUnauthorized ? 1 : 0);

      await jest.advanceTimersByTimeAsync(120_000);
      expect(bootstrap).toHaveBeenCalledTimes(1);
    }
  );

  it('destroy cancels the pending 60 s timer', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unavailable' });
    const { policy } = createHarness(bootstrap);

    const start = policy.start();
    await jest.advanceTimersByTimeAsync(7_000);
    await start;

    policy.destroy();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(bootstrap).toHaveBeenCalledTimes(4);
  });

  it('cancels a pending 429 wait when reset invalidates the cycle', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'rate-limited', retryAfterMs: 5_000 });
    const { policy } = createHarness(bootstrap);

    const decision = policy.onClosed(CLOSED_CONTEXT);
    await jest.advanceTimersByTimeAsync(0);
    policy.reset();

    await expect(decision).resolves.toEqual({ action: 'lost' });
    await jest.advanceTimersByTimeAsync(120_000);
    expect(bootstrap).toHaveBeenCalledTimes(1);
  });

  it('returns cancelled when reset invalidates an in-flight start', async () => {
    const pending = createDeferred<TenantDashboardBootstrapResult>();
    const bootstrap = jest.fn().mockReturnValue(pending.promise);
    const { onUnauthorized, policy } = createHarness(bootstrap);

    const start = policy.start();
    policy.reset();
    pending.resolve({ outcome: 'unauthorized' });

    await expect(start).resolves.toEqual({ outcome: 'cancelled' });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('refuses to start after destroy', async () => {
    const bootstrap = jest.fn();
    const { policy } = createHarness(bootstrap);

    policy.destroy();

    await expect(policy.start()).resolves.toEqual({ outcome: 'cancelled' });
    expect(bootstrap).not.toHaveBeenCalled();
  });

  it('notifies unauthorized on a 401 from an automatic cycle and stops', async () => {
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unauthorized' });
    const { onUnauthorized, policy } = createHarness(bootstrap);

    const start = policy.start();
    await jest.advanceTimersByTimeAsync(7_000);
    await start;
    expect(onUnauthorized).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(60_000);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(120_000);
    expect(bootstrap).toHaveBeenCalledTimes(5);
  });

  it('ignores an automatic cycle invalidated by reset', async () => {
    const auto = createDeferred<TenantDashboardBootstrapResult>();
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockResolvedValueOnce({ outcome: 'unavailable' })
      .mockReturnValueOnce(auto.promise);
    const { onUnauthorized, policy } = createHarness(bootstrap);

    const start = policy.start();
    await jest.advanceTimersByTimeAsync(7_000);
    await start;

    await jest.advanceTimersByTimeAsync(60_000);
    expect(bootstrap).toHaveBeenCalledTimes(5);

    policy.reset();
    auto.resolve({ outcome: 'unauthorized' });
    await jest.advanceTimersByTimeAsync(0);

    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('halts after three cycles that never open a source', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });
    const { policy } = createHarness(bootstrap);

    await expect(policy.start()).resolves.toEqual({ outcome: 'ready' });
    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({ action: 'lost' });

    await jest.advanceTimersByTimeAsync(60_000);
    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({ action: 'lost' });

    await jest.advanceTimersByTimeAsync(60_000);
    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({ action: 'lost' });

    await expect(policy.onClosed(CLOSED_CONTEXT)).resolves.toEqual({ action: 'lost' });
    await jest.advanceTimersByTimeAsync(180_000);
    expect(bootstrap).toHaveBeenCalledTimes(3);
  });
});
