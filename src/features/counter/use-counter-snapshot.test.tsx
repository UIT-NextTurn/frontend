import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import { fetchCounterServices, fetchCounterSnapshot } from './counter-api';
import { CounterApiError } from './counter-request';
import type { CounterService, CounterSnapshot } from './counter-snapshot.schema';
import { useCounterSnapshot } from './use-counter-snapshot';

jest.mock('./counter-api', () => ({
  fetchCounterSnapshot: jest.fn(),
  fetchCounterServices: jest.fn(),
}));

const mockedFetchSnapshot = fetchCounterSnapshot as jest.MockedFunction<
  typeof fetchCounterSnapshot
>;
const mockedFetchServices = fetchCounterServices as jest.MockedFunction<
  typeof fetchCounterServices
>;

function makeSnapshot(
  serviceId: string | null = 'svc-1',
  serverTimeUtc: string | null = '2026-12-20T10:00:00.000Z'
): CounterSnapshot {
  return {
    board: {
      workDate: '2026-12-20',
      serviceId,
      waitingTickets: [],
      callingTickets: [],
      servingTickets: [],
      completedTickets: [],
      servicePoints: [],
    },
    appointments: [],
    tickets: [],
    serverTimeUtc,
    tenantTimeZone: 'UTC',
  };
}

const service: CounterService = {
  id: 'svc-1',
  serviceCode: 'SVC-0001',
  serviceName: 'Khám tổng quát',
  standardDuration: 15,
  price: 150000,
  status: 'ACTIVE',
  createdAt: null,
  updatedAt: null,
};

function createDeferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason?: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('useCounterSnapshot', () => {
  let visibility: DocumentVisibilityState = 'visible';

  beforeEach(() => {
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
    mockedFetchSnapshot.mockResolvedValue(makeSnapshot());
    mockedFetchServices.mockResolvedValue([service]);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    mockedFetchSnapshot.mockReset();
    mockedFetchServices.mockReset();
  });

  function setVisibility(next: DocumentVisibilityState) {
    visibility = next;
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }

  it('loads the shared snapshot and services, computes serverClockOffsetMs, and refetches on demand', async () => {
    const { result, unmount } = renderHook(() => useCounterSnapshot('svc-1'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.snapshot).not.toBeNull();
    });
    await waitFor(() => {
      expect(result.current.services).toEqual([service]);
    });

    expect(mockedFetchSnapshot).toHaveBeenCalledWith('svc-1', expect.any(AbortSignal));
    expect(mockedFetchServices).toHaveBeenCalledTimes(1);
    expect(result.current.countdownSeconds).toBe(10);
    expect(result.current.serverClockOffsetMs).not.toBeNull();

    const callsBeforeRefresh = mockedFetchSnapshot.mock.calls.length;
    act(() => {
      result.current.refresh();
    });
    await waitFor(() => {
      expect(mockedFetchSnapshot.mock.calls.length).toBe(callsBeforeRefresh + 1);
    });

    await act(async () => {
      const resultValue = await result.current.runMutation(async () => 'done');
      expect(resultValue).toBe('done');
    });

    act(() => {
      result.current.beginMutation();
      result.current.endMutation();
    });
    await waitFor(() => {
      expect(result.current.isMutationInFlight).toBe(false);
    });

    unmount();
  });

  it('refreshes every 10 seconds while visible and counts down each second', async () => {
    jest.useFakeTimers();
    const { result, unmount } = renderHook(() => useCounterSnapshot('svc-1'), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);
    expect(result.current.countdownSeconds).toBe(10);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(9_000);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);
    expect(result.current.countdownSeconds).toBe(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1_000);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(2);
    expect(result.current.countdownSeconds).toBe(10);

    unmount();
  });

  it('pauses countdown and polling while hidden and refetches with a reset timer when visible again', async () => {
    jest.useFakeTimers();
    const { result, unmount } = renderHook(() => useCounterSnapshot('svc-1'), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_000);
    });
    expect(result.current.countdownSeconds).toBe(7);

    setVisibility('hidden');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);
    expect(result.current.countdownSeconds).toBe(7);

    setVisibility('visible');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(2);
    expect(result.current.countdownSeconds).toBe(10);

    unmount();
  });

  it('refetches immediately on window focus and resets the countdown', async () => {
    jest.useFakeTimers();
    const { result, unmount } = renderHook(() => useCounterSnapshot('svc-1'), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(4_000);
    });
    expect(result.current.countdownSeconds).toBe(6);

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(2);
    expect(result.current.countdownSeconds).toBe(10);

    unmount();
  });

  it('suspends polling and countdown during mutations and refetches when the last mutation ends', async () => {
    jest.useFakeTimers();
    const { result, unmount } = renderHook(() => useCounterSnapshot('svc-1'), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_000);
    });
    expect(result.current.countdownSeconds).toBe(7);

    act(() => {
      result.current.beginMutation();
      result.current.beginMutation();
    });
    expect(result.current.isMutationInFlight).toBe(true);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);
    expect(result.current.countdownSeconds).toBe(7);

    act(() => {
      result.current.endMutation();
    });
    expect(result.current.isMutationInFlight).toBe(true);
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.endMutation();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.isMutationInFlight).toBe(false);
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(2);
    expect(result.current.countdownSeconds).toBe(10);

    unmount();
  });

  it('halts polling and ignores focus/visibility events after a 401 response and recovers on manual refresh', async () => {
    jest.useFakeTimers();
    const unauthorizedError = new CounterApiError(
      'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      401,
      { errorCode: 'SYS_008' }
    );
    mockedFetchSnapshot
      .mockRejectedValueOnce(unauthorizedError)
      .mockResolvedValue(makeSnapshot('svc-1'));

    const { result, unmount } = renderHook(() => useCounterSnapshot('svc-1'), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.sessionExpired).toBe(true);
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    setVisibility('hidden');
    setVisibility('visible');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);
    expect(result.current.sessionExpired).toBe(true);

    act(() => {
      result.current.refresh();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(2);
    expect(result.current.sessionExpired).toBe(false);

    unmount();
  });

  it('prevents post-mutation refresh when markSessionExpired is called during a mutation', async () => {
    jest.useFakeTimers();
    const { result, unmount } = renderHook(() => useCounterSnapshot('svc-1'), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.runMutation(async () => {
        result.current.markSessionExpired();
      });
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.sessionExpired).toBe(true);
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(30_000);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    unmount();
  });

  it('refetches and aborts stale requests when the service scope changes', async () => {
    const first = createDeferred<CounterSnapshot>();
    const second = createDeferred<CounterSnapshot>();
    mockedFetchSnapshot.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const { result, rerender, unmount } = renderHook(
      ({ serviceId }: { serviceId: string | null }) => useCounterSnapshot(serviceId),
      { initialProps: { serviceId: 'svc-1' as string | null }, wrapper: createWrapper() }
    );

    await waitFor(() => {
      expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);
    });
    const firstSignal = mockedFetchSnapshot.mock.calls[0]?.[1];
    expect(firstSignal?.aborted).toBe(false);

    rerender({ serviceId: 'svc-2' });

    await waitFor(() => {
      expect(mockedFetchSnapshot).toHaveBeenCalledTimes(2);
    });
    expect(firstSignal?.aborted).toBe(true);
    expect(mockedFetchSnapshot).toHaveBeenLastCalledWith('svc-2', expect.any(AbortSignal));

    act(() => {
      second.resolve(makeSnapshot('svc-2'));
    });

    await waitFor(() => {
      expect(result.current.snapshot?.board.serviceId).toBe('svc-2');
    });

    unmount();
  });

  it('retries failed services loading on manual refresh and uses Vietnamese fallbacks for empty errors', async () => {
    mockedFetchSnapshot.mockRejectedValueOnce(new Error('   ')).mockResolvedValue(makeSnapshot());
    mockedFetchServices.mockRejectedValueOnce(new Error('   ')).mockResolvedValueOnce([service]);

    const { result, unmount } = renderHook(() => useCounterSnapshot('svc-1'), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(result.current.error).toBe('Không thể tải bảng điều phối. Vui lòng thử lại.');
      expect(result.current.servicesError).toBe(
        'Không thể tải danh mục dịch vụ. Vui lòng thử lại.'
      );
    });

    act(() => {
      result.current.refresh();
    });

    await waitFor(() => {
      expect(result.current.services).toEqual([service]);
      expect(result.current.servicesError).toBeNull();
      expect(result.current.error).toBeNull();
    });

    unmount();
  });

  it('emits per-second ticks through subscribeCountdown without re-rendering the hook consumer', async () => {
    jest.useFakeTimers();
    let renderCount = 0;

    const { result, unmount } = renderHook(
      () => {
        renderCount += 1;
        return useCounterSnapshot('svc-1');
      },
      { wrapper: createWrapper() }
    );

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockedFetchSnapshot).toHaveBeenCalledTimes(1);

    const observedTicks: number[] = [];
    const unsubscribe = result.current.subscribeCountdown(() => {
      observedTicks.push(result.current.getCountdownSeconds());
    });

    const rendersAfterMount = renderCount;
    for (let second = 0; second < 9; second += 1) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1_000);
      });
    }

    expect(observedTicks).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(result.current.getCountdownSeconds()).toBe(1);
    expect(renderCount).toBe(rendersAfterMount);

    setVisibility('hidden');
    for (let second = 0; second < 5; second += 1) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1_000);
      });
    }
    expect(result.current.getCountdownSeconds()).toBe(1);
    expect(observedTicks).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1]);

    setVisibility('visible');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.getCountdownSeconds()).toBe(10);
    expect(observedTicks[observedTicks.length - 1]).toBe(10);

    unsubscribe();
    unmount();
  });
});
