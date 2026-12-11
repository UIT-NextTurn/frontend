import { act, renderHook } from '@testing-library/react';

import {
  createMockEventSourceHarness,
  type MockEventSource,
  type MockEventSourceHarness,
} from '@/lib/testing/mock-event-source';

import {
  TENANT_DASHBOARD_STREAM_PATH,
  type TenantDashboardBootstrapResult,
} from './tenant-dashboard-stream';
import { useTenantDashboardStream } from './use-tenant-dashboard-stream';

function latestSource(sources: MockEventSourceHarness['sources']): MockEventSource {
  const source = sources.at(-1);
  if (!source) {
    throw new Error('No EventSource was created.');
  }
  return source;
}

async function flushStreamWork(): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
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

describe('useTenantDashboardStream', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('bootstraps first, then opens one authenticated same-origin stream', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });
    const navigate = jest.fn();

    const { result } = renderHook(() =>
      useTenantDashboardStream({
        bootstrap,
        navigate,
        eventSourceFactory: harness.factory,
      })
    );

    expect(harness.sources).toHaveLength(0);
    expect(result.current).toMatchObject({ state: 'reconnecting', label: 'syncing' });
    expect(typeof result.current.refresh).toBe('function');

    await flushStreamWork();

    expect(bootstrap).toHaveBeenCalledTimes(1);
    expect(harness.sources).toHaveLength(1);
    expect(harness.sources[0]?.url).toBe(TENANT_DASHBOARD_STREAM_PATH);
    expect(harness.sources[0]?.withCredentials).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('routes an initial 401 to the configured loginPath and never opens a stream', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unauthorized' });
    const navigate = jest.fn();

    const { result } = renderHook(() =>
      useTenantDashboardStream({
        bootstrap,
        navigate,
        loginPath: '/pk-alpha/login',
        eventSourceFactory: harness.factory,
      })
    );

    await flushStreamWork();

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/pk-alpha/login');
    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    expect(harness.sources).toHaveLength(0);
  });

  it('routes an initial 401 to /login by default', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unauthorized' });
    const navigate = jest.fn();

    renderHook(() => useTenantDashboardStream({ bootstrap, navigate }));

    await flushStreamWork();

    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('settles an initial 403 to lost without automatic recovery', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'rejected' });
    const navigate = jest.fn();

    const { result } = renderHook(() =>
      useTenantDashboardStream({ bootstrap, navigate, eventSourceFactory: harness.factory })
    );

    await flushStreamWork();

    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    expect(navigate).not.toHaveBeenCalled();
    expect(harness.sources).toHaveLength(0);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(120_000);
    });
    expect(bootstrap).toHaveBeenCalledTimes(1);
  });

  it('retries an initial 429 after the clamped Retry-After and then opens the stream', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'rate-limited', retryAfterMs: 7_000 })
      .mockResolvedValueOnce({ outcome: 'ready' });

    renderHook(() =>
      useTenantDashboardStream({
        bootstrap,
        navigate: jest.fn(),
        eventSourceFactory: harness.factory,
      })
    );

    await flushStreamWork();
    expect(bootstrap).toHaveBeenCalledTimes(1);
    expect(harness.sources).toHaveLength(0);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(6_999);
    });
    expect(harness.sources).toHaveLength(0);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(bootstrap).toHaveBeenCalledTimes(2);
    expect(harness.sources).toHaveLength(1);
  });

  it('runs the initial 1 s, 2 s, and 4 s backoff, then retries automatically after 60 s', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unavailable' });

    const { result } = renderHook(() =>
      useTenantDashboardStream({
        bootstrap,
        navigate: jest.fn(),
        eventSourceFactory: harness.factory,
      })
    );

    await flushStreamWork();
    expect(bootstrap).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });
    expect(bootstrap).toHaveBeenCalledTimes(2);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(2_000);
    });
    expect(bootstrap).toHaveBeenCalledTimes(3);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(4_000);
    });
    await flushStreamWork();

    expect(bootstrap).toHaveBeenCalledTimes(4);
    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    expect(harness.sources).toHaveLength(0);

    bootstrap.mockResolvedValue({ outcome: 'ready' });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    await flushStreamWork();

    expect(bootstrap).toHaveBeenCalledTimes(5);
    expect(harness.sources).toHaveLength(1);

    act(() => {
      latestSource(harness.sources).emitOpen();
    });
    expect(result.current).toMatchObject({ state: 'live', label: 'syncing' });
  });

  it('re-bootstraps and opens a fresh authenticated stream after a CLOSED connection', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    renderHook(() =>
      useTenantDashboardStream({
        bootstrap,
        navigate: jest.fn(),
        eventSourceFactory: harness.factory,
      })
    );

    await flushStreamWork();
    expect(harness.sources).toHaveLength(1);

    act(() => {
      latestSource(harness.sources).emitOpen();
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(bootstrap).toHaveBeenCalledTimes(2);
    expect(harness.sources).toHaveLength(2);
    expect(harness.sources[1]?.url).toBe(TENANT_DASHBOARD_STREAM_PATH);
    expect(harness.sources[1]?.withCredentials).toBe(true);
  });

  it('settles a recovery 401 to lost and routes to login without another stream', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'ready' })
      .mockResolvedValueOnce({ outcome: 'unauthorized' });
    const navigate = jest.fn();

    const { result } = renderHook(() =>
      useTenantDashboardStream({ bootstrap, navigate, eventSourceFactory: harness.factory })
    );

    await flushStreamWork();
    act(() => {
      latestSource(harness.sources).emitOpen();
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
      await jest.advanceTimersByTimeAsync(0);
    });
    await flushStreamWork();

    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    expect(harness.sources).toHaveLength(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('settles a recovery 403 to lost without another stream', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'ready' })
      .mockResolvedValueOnce({ outcome: 'rejected' });
    const navigate = jest.fn();

    const { result } = renderHook(() =>
      useTenantDashboardStream({ bootstrap, navigate, eventSourceFactory: harness.factory })
    );

    await flushStreamWork();
    act(() => {
      latestSource(harness.sources).emitOpen();
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
      await jest.advanceTimersByTimeAsync(0);
    });
    await flushStreamWork();

    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    expect(harness.sources).toHaveLength(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('retries a recovery 429 once after the clamped Retry-After', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest
      .fn()
      .mockResolvedValueOnce({ outcome: 'ready' })
      .mockResolvedValueOnce({ outcome: 'rate-limited', retryAfterMs: 7_000 })
      .mockResolvedValueOnce({ outcome: 'ready' });

    const { result } = renderHook(() =>
      useTenantDashboardStream({
        bootstrap,
        navigate: jest.fn(),
        eventSourceFactory: harness.factory,
      })
    );

    await flushStreamWork();
    act(() => {
      latestSource(harness.sources).emitOpen();
    });

    await act(async () => {
      latestSource(harness.sources).emitError(2);
      await jest.advanceTimersByTimeAsync(6_999);
    });
    expect(harness.sources).toHaveLength(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    await act(async () => {
      await jest.runOnlyPendingTimersAsync();
    });
    expect(bootstrap).toHaveBeenCalledTimes(3);
    expect(harness.sources).toHaveLength(2);
    expect(result.current.state).toBe('reconnecting');
  });

  describe('SESSION_REVOKED', () => {
    it('closes the active source, re-bootstraps, and opens a cold-start source', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

      const { result } = renderHook(() =>
        useTenantDashboardStream({
          bootstrap,
          navigate: jest.fn(),
          eventSourceFactory: harness.factory,
        })
      );

      await flushStreamWork();
      const first = latestSource(harness.sources);
      act(() => {
        first.emitOpen();
      });

      act(() => {
        first.emitEvent(
          'SESSION_REVOKED',
          JSON.stringify({ eventType: 'SESSION_REVOKED' }),
          'boot.1'
        );
      });

      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(first.closed).toBe(true);
      expect(bootstrap).toHaveBeenCalledTimes(2);
      expect(harness.sources).toHaveLength(2);
      expect(result.current.lastEvent).toMatchObject({ eventName: 'SESSION_REVOKED' });
      expect(result.current.state).toBe('reconnecting');
    });

    it('routes a revoked session 401 to login without opening another source', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest
        .fn()
        .mockResolvedValueOnce({ outcome: 'ready' })
        .mockResolvedValueOnce({ outcome: 'unauthorized' });
      const navigate = jest.fn();

      const { result } = renderHook(() =>
        useTenantDashboardStream({ bootstrap, navigate, eventSourceFactory: harness.factory })
      );

      await flushStreamWork();
      const first = latestSource(harness.sources);
      act(() => {
        first.emitOpen();
        first.emitEvent(
          'SESSION_REVOKED',
          JSON.stringify({ eventType: 'SESSION_REVOKED' }),
          'boot.2'
        );
      });

      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      await flushStreamWork();

      expect(first.closed).toBe(true);
      expect(harness.sources).toHaveLength(1);
      expect(navigate).toHaveBeenCalledWith('/login');
      expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    });
  });

  describe('manual Làm mới and stale bootstrap guard', () => {
    it('keeps the disconnected badge after Làm mới until the fresh source opens', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unavailable' });

      const { result } = renderHook(() =>
        useTenantDashboardStream({
          bootstrap,
          navigate: jest.fn(),
          eventSourceFactory: harness.factory,
        })
      );

      await flushStreamWork();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(7_000);
      });
      await flushStreamWork();

      expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });

      bootstrap.mockResolvedValue({ outcome: 'ready' });
      act(() => {
        result.current.refresh();
      });

      expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });

      await flushStreamWork();

      expect(harness.sources).toHaveLength(1);
      expect(result.current).toMatchObject({ state: 'reconnecting', label: 'disconnected' });

      act(() => {
        latestSource(harness.sources).emitOpen();
      });

      expect(result.current).toMatchObject({ state: 'live', label: 'syncing' });
    });

    it('cancels the pending 60 s timer and opens a fresh stream', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unavailable' });

      const { result } = renderHook(() =>
        useTenantDashboardStream({
          bootstrap,
          navigate: jest.fn(),
          eventSourceFactory: harness.factory,
        })
      );

      await flushStreamWork();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(7_000);
      });
      await flushStreamWork();

      expect(result.current.state).toBe('lost');
      expect(bootstrap).toHaveBeenCalledTimes(4);

      bootstrap.mockResolvedValue({ outcome: 'ready' });
      act(() => {
        result.current.refresh();
      });
      await flushStreamWork();

      expect(bootstrap).toHaveBeenCalledTimes(5);
      expect(harness.sources).toHaveLength(1);

      await act(async () => {
        await jest.advanceTimersByTimeAsync(120_000);
      });
      expect(bootstrap).toHaveBeenCalledTimes(5);
    });

    it('ignores a stale initial bootstrap completion after refresh', async () => {
      const harness = createMockEventSourceHarness();
      const stale = createDeferred<TenantDashboardBootstrapResult>();
      const fresh = createDeferred<TenantDashboardBootstrapResult>();
      const bootstrap = jest
        .fn()
        .mockReturnValueOnce(stale.promise)
        .mockReturnValueOnce(fresh.promise);
      const navigate = jest.fn();

      const { result } = renderHook(() =>
        useTenantDashboardStream({
          bootstrap,
          navigate,
          eventSourceFactory: harness.factory,
        })
      );

      await flushStreamWork();
      expect(bootstrap).toHaveBeenCalledTimes(1);

      act(() => {
        result.current.refresh();
      });
      expect(bootstrap).toHaveBeenCalledTimes(2);

      await act(async () => {
        stale.resolve({ outcome: 'unauthorized' });
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(navigate).not.toHaveBeenCalled();
      expect(result.current.state).not.toBe('lost');
      expect(harness.sources).toHaveLength(0);

      await act(async () => {
        fresh.resolve({ outcome: 'ready' });
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(navigate).not.toHaveBeenCalled();
      expect(harness.sources).toHaveLength(1);
    });

    it('prevents a stale recovery completion from replacing a newer source', async () => {
      const harness = createMockEventSourceHarness();
      const recovery = createDeferred<TenantDashboardBootstrapResult>();
      const manual = createDeferred<TenantDashboardBootstrapResult>();
      const bootstrap = jest
        .fn()
        .mockResolvedValueOnce({ outcome: 'ready' })
        .mockReturnValueOnce(recovery.promise)
        .mockReturnValueOnce(manual.promise);
      const navigate = jest.fn();

      const { result } = renderHook(() =>
        useTenantDashboardStream({ bootstrap, navigate, eventSourceFactory: harness.factory })
      );

      await flushStreamWork();
      const first = latestSource(harness.sources);
      act(() => {
        first.emitOpen();
      });

      await act(async () => {
        first.emitError(2);
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(bootstrap).toHaveBeenCalledTimes(2);

      act(() => {
        result.current.refresh();
      });
      expect(bootstrap).toHaveBeenCalledTimes(3);

      await act(async () => {
        manual.resolve({ outcome: 'ready' });
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(harness.sources).toHaveLength(2);
      act(() => {
        latestSource(harness.sources).emitOpen();
      });
      expect(result.current.state).toBe('live');

      await act(async () => {
        recovery.resolve({ outcome: 'unauthorized' });
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(navigate).not.toHaveBeenCalled();
      expect(harness.sources).toHaveLength(2);
      expect(result.current.state).toBe('live');
    });

    it('ignores refresh after unmount', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

      const { result, unmount } = renderHook(() =>
        useTenantDashboardStream({
          bootstrap,
          navigate: jest.fn(),
          eventSourceFactory: harness.factory,
        })
      );

      await flushStreamWork();
      const refresh = result.current.refresh;
      unmount();
      refresh();

      expect(bootstrap).toHaveBeenCalledTimes(1);
    });

    it('ignores a manual refresh that resolves after unmount', async () => {
      const harness = createMockEventSourceHarness();
      const pending = createDeferred<TenantDashboardBootstrapResult>();
      const bootstrap = jest
        .fn()
        .mockResolvedValueOnce({ outcome: 'ready' })
        .mockReturnValueOnce(pending.promise);

      const { result, unmount } = renderHook(() =>
        useTenantDashboardStream({
          bootstrap,
          navigate: jest.fn(),
          eventSourceFactory: harness.factory,
        })
      );

      await flushStreamWork();
      act(() => {
        result.current.refresh();
      });
      unmount();

      await act(async () => {
        pending.resolve({ outcome: 'ready' });
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(harness.sources).toHaveLength(1);
      expect(harness.sources[0]?.closed).toBe(true);
    });
  });

  it('publishes the latest stream event', async () => {
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(() =>
      useTenantDashboardStream({
        bootstrap,
        navigate: jest.fn(),
        eventSourceFactory: harness.factory,
      })
    );

    await flushStreamWork();
    act(() => {
      latestSource(harness.sources).emitOpen();
      latestSource(harness.sources).emitEvent(
        'INITIAL_SNAPSHOT',
        JSON.stringify({ eventType: 'INITIAL_SNAPSHOT' }),
        'boot.1'
      );
    });

    expect(result.current.lastEvent).toMatchObject({
      eventName: 'INITIAL_SNAPSHOT',
      lastEventId: 'boot.1',
      isReset: true,
    });
  });

  it('ignores a bootstrap completion after unmount', async () => {
    const harness = createMockEventSourceHarness();
    const pending = createDeferred<TenantDashboardBootstrapResult>();
    const bootstrap = jest.fn().mockReturnValue(pending.promise);

    const { unmount } = renderHook(() =>
      useTenantDashboardStream({
        bootstrap,
        navigate: jest.fn(),
        eventSourceFactory: harness.factory,
      })
    );

    await flushStreamWork();
    unmount();

    await act(async () => {
      pending.resolve({ outcome: 'ready' });
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(harness.sources).toHaveLength(0);
  });

  it('does not bootstrap while disabled', () => {
    const bootstrap = jest.fn();

    renderHook(() => useTenantDashboardStream({ enabled: false, bootstrap }));

    expect(bootstrap).not.toHaveBeenCalled();
  });
});
