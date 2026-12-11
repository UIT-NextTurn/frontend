import { act, renderHook, waitFor } from '@testing-library/react';

import { createMockEventSourceHarness } from '@/lib/testing/mock-event-source';

import { TENANT_DASHBOARD_STREAM_PATH } from './tenant-dashboard-stream';
import { useTenantDashboardStream } from './use-tenant-dashboard-stream';

function openAndClose(
  source: { emitOpen(): void; emitError(readyState: number): void } | undefined
): void {
  act(() => {
    source?.emitOpen();
    source?.emitError(2);
  });
}

describe('useTenantDashboardStream bootstrap', () => {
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

    await waitFor(() => expect(harness.sources).toHaveLength(1));

    expect(bootstrap).toHaveBeenCalledTimes(1);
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

    await waitFor(() => expect(result.current.state).toBe('lost'));

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('/pk-alpha/login');
    expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
    expect(harness.sources).toHaveLength(0);
  });

  it('routes an initial 401 to /login by default', async () => {
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unauthorized' });
    const navigate = jest.fn();

    renderHook(() => useTenantDashboardStream({ bootstrap, navigate }));

    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/login'));
  });

  it.each([
    { outcome: 'rejected' },
    { outcome: 'rate-limited' },
    { outcome: 'unavailable' },
  ] as const)(
    'settles an initial $outcome bootstrap to lost without navigating or opening a stream',
    async (bootstrapResult) => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue(bootstrapResult);
      const navigate = jest.fn();

      const { result } = renderHook(() =>
        useTenantDashboardStream({ bootstrap, navigate, eventSourceFactory: harness.factory })
      );

      await waitFor(() => expect(result.current.state).toBe('lost'));

      expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
      expect(navigate).not.toHaveBeenCalled();
      expect(harness.sources).toHaveLength(0);
    }
  );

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

    await waitFor(() => expect(harness.sources).toHaveLength(1));
    openAndClose(harness.sources[0]);
    await waitFor(() => expect(harness.sources).toHaveLength(2));

    expect(bootstrap).toHaveBeenCalledTimes(2);
    expect(harness.sources[1]?.url).toBe(TENANT_DASHBOARD_STREAM_PATH);
    expect(harness.sources[1]?.withCredentials).toBe(true);
  });

  it.each([
    { outcome: 'unauthorized' as const, expectsNavigate: true },
    { outcome: 'rejected' as const, expectsNavigate: false },
    { outcome: 'rate-limited' as const, expectsNavigate: false },
    { outcome: 'unavailable' as const, expectsNavigate: false },
  ])(
    'settles a $outcome recovery to lost without opening another stream',
    async ({ outcome, expectsNavigate }) => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest
        .fn()
        .mockResolvedValueOnce({ outcome: 'ready' })
        .mockResolvedValueOnce({ outcome });
      const navigate = jest.fn();

      const { result } = renderHook(() =>
        useTenantDashboardStream({ bootstrap, navigate, eventSourceFactory: harness.factory })
      );

      await waitFor(() => expect(harness.sources).toHaveLength(1));
      openAndClose(harness.sources[0]);
      await waitFor(() => expect(result.current.state).toBe('lost'));

      expect(result.current).toMatchObject({ state: 'lost', label: 'disconnected' });
      expect(harness.sources).toHaveLength(1);
      expect(navigate).toHaveBeenCalledTimes(expectsNavigate ? 1 : 0);
      expect(bootstrap).toHaveBeenCalledTimes(2);
    }
  );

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

    await waitFor(() => expect(harness.sources).toHaveLength(1));
    act(() => {
      harness.sources[0]?.emitOpen();
      harness.sources[0]?.emitEvent(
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
    let resolveBootstrap: ((result: { outcome: 'ready' }) => void) | undefined;
    const bootstrap = jest.fn(
      () =>
        new Promise<{ outcome: 'ready' }>((resolve) => {
          resolveBootstrap = resolve;
        })
    );

    const { unmount } = renderHook(() =>
      useTenantDashboardStream({
        bootstrap,
        navigate: jest.fn(),
        eventSourceFactory: harness.factory,
      })
    );

    unmount();
    await act(async () => {
      resolveBootstrap?.({ outcome: 'ready' });
      await Promise.resolve();
    });

    expect(harness.sources).toHaveLength(0);
  });

  it('does not bootstrap while disabled', () => {
    const bootstrap = jest.fn();

    renderHook(() => useTenantDashboardStream({ enabled: false, bootstrap }));

    expect(bootstrap).not.toHaveBeenCalled();
  });
});
