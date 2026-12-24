import { CounterApiError } from './counter-request';
import type { CounterService, CounterSnapshot } from './counter-snapshot.schema';

import {
  CounterSnapshotCoordinator,
  type CounterRefreshState,
  type CounterSnapshotFetchInput,
} from './counter-refresh-coordinator';

function makeSnapshot(serverTimeUtc: string | null = '2026-12-20T10:00:00.000Z'): CounterSnapshot {
  return {
    board: {
      workDate: '2026-12-20',
      serviceId: null,
      waitingTickets: [],
      callingTickets: [],
      servingTickets: [],
      completedTickets: [],
      specialists: [],
    },
    appointments: [],
    tickets: [],
    serverTimeUtc,
  };
}

function makeService(id = 'svc-1'): CounterService {
  return {
    id,
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    standardDuration: 15,
    price: 150000,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
  };
}

function createDeferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (reason?: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushPromises() {
  await jest.advanceTimersByTimeAsync(0);
}

describe('CounterSnapshotCoordinator', () => {
  let visibility: DocumentVisibilityState = 'visible';

  beforeEach(() => {
    jest.useFakeTimers();
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  function setVisibility(next: DocumentVisibilityState) {
    visibility = next;
    document.dispatchEvent(new Event('visibilitychange'));
  }

  function createCoordinator(
    overrides: Partial<{
      fetchSnapshot: jest.Mock<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>;
      fetchServices: jest.Mock<Promise<CounterService[]>, [{ signal: AbortSignal }]>;
      serviceId: string | null;
      now: () => number;
      onChange: (state: CounterRefreshState) => void;
    }> = {}
  ) {
    const fetchSnapshot =
      overrides.fetchSnapshot ??
      jest
        .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
        .mockResolvedValue(makeSnapshot());
    const fetchServices =
      overrides.fetchServices ??
      jest
        .fn<Promise<CounterService[]>, [{ signal: AbortSignal }]>()
        .mockResolvedValue([makeService()]);
    const coordinator = new CounterSnapshotCoordinator({
      serviceId: overrides.serviceId ?? null,
      fetchSnapshot,
      fetchServices,
      document,
      window,
      now: overrides.now ?? (() => Date.parse('2026-12-20T09:59:55.000Z')),
      onChange: overrides.onChange,
    });
    return { coordinator, fetchSnapshot, fetchServices };
  }

  it('defaults to the browser document and window listeners when none are injected', async () => {
    const fetchSnapshot = jest
      .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
      .mockResolvedValue(makeSnapshot());
    const fetchServices = jest
      .fn<Promise<CounterService[]>, [{ signal: AbortSignal }]>()
      .mockResolvedValue([makeService()]);
    const coordinator = new CounterSnapshotCoordinator({ fetchSnapshot, fetchServices });

    coordinator.start();
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    setVisibility('hidden');
    await jest.advanceTimersByTimeAsync(20_000);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);

    coordinator.stop();
  });

  it('loads the snapshot and services on start and computes the server clock offset', async () => {
    const snapshot = makeSnapshot();
    const service = makeService();
    const onChange = jest.fn();
    const { coordinator, fetchSnapshot, fetchServices } = createCoordinator({
      fetchSnapshot: jest
        .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
        .mockResolvedValue(snapshot),
      fetchServices: jest
        .fn<Promise<CounterService[]>, [{ signal: AbortSignal }]>()
        .mockResolvedValue([service]),
      onChange,
    });

    coordinator.start();
    coordinator.start();
    await flushPromises();

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(fetchSnapshot).toHaveBeenCalledWith({
      serviceId: null,
      signal: expect.any(AbortSignal),
    });
    expect(fetchServices).toHaveBeenCalledTimes(1);
    expect(coordinator.getState()).toMatchObject({
      snapshot,
      services: [service],
      servicesError: null,
      error: null,
      isRefreshing: false,
      isMutationInFlight: false,
      countdownSeconds: 10,
      serverClockOffsetMs: 5_000,
    });
    expect(onChange).toHaveBeenCalled();

    coordinator.stop();
  });

  it('refreshes the shared snapshot every 10 seconds while visible', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(9_000);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(coordinator.getState().countdownSeconds).toBe(1);

    await jest.advanceTimersByTimeAsync(1_000);
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    expect(coordinator.getState().countdownSeconds).toBe(10);

    coordinator.stop();
  });

  it('pauses the countdown while hidden and refetches with a reset timer when visible again', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();

    await jest.advanceTimersByTimeAsync(3_000);
    expect(coordinator.getState().countdownSeconds).toBe(7);

    setVisibility('hidden');
    await jest.advanceTimersByTimeAsync(30_000);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(coordinator.getState().countdownSeconds).toBe(7);

    setVisibility('visible');
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    expect(coordinator.getState().countdownSeconds).toBe(10);

    coordinator.stop();
  });

  it('does not fetch while hidden on window focus or manual refresh', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();
    setVisibility('hidden');

    window.dispatchEvent(new Event('focus'));
    coordinator.refresh();
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    coordinator.stop();
  });

  it('refetches immediately on window focus and resets the countdown', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();

    await jest.advanceTimersByTimeAsync(4_000);
    expect(coordinator.getState().countdownSeconds).toBe(6);

    window.dispatchEvent(new Event('focus'));
    await flushPromises();

    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    expect(coordinator.getState().countdownSeconds).toBe(10);

    coordinator.stop();
  });

  it('suspends the timer while a mutation is in flight and refetches when it settles', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();

    await jest.advanceTimersByTimeAsync(3_000);
    expect(coordinator.getState().countdownSeconds).toBe(7);

    coordinator.beginMutation();
    expect(coordinator.getState().isMutationInFlight).toBe(true);
    await jest.advanceTimersByTimeAsync(30_000);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(coordinator.getState().countdownSeconds).toBe(7);

    coordinator.endMutation();
    await flushPromises();

    expect(coordinator.getState().isMutationInFlight).toBe(false);
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    expect(coordinator.getState().countdownSeconds).toBe(10);

    coordinator.stop();
  });

  it('tracks nested mutations and only resumes after the last one ends', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();

    coordinator.beginMutation();
    coordinator.beginMutation();
    coordinator.endMutation();
    coordinator.endMutation();
    await flushPromises();
    await jest.advanceTimersByTimeAsync(0);

    expect(coordinator.getState().isMutationInFlight).toBe(false);
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);

    coordinator.endMutation();
    expect(coordinator.getState().isMutationInFlight).toBe(false);

    coordinator.stop();
  });

  it('runMutation suspends the timer and refreshes after success and failure', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();

    let inFlightDuringTask = false;
    const result = await coordinator.runMutation(async () => {
      inFlightDuringTask = coordinator.getState().isMutationInFlight;
      return 'done';
    });
    await flushPromises();

    expect(result).toBe('done');
    expect(inFlightDuringTask).toBe(true);
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);

    await expect(
      coordinator.runMutation(async () => {
        throw new Error('mutation failed');
      })
    ).rejects.toThrow('mutation failed');
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(3);
    expect(coordinator.getState().isMutationInFlight).toBe(false);

    coordinator.stop();
  });

  it('manual refresh resets the 10s timer and refetches the snapshot', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();

    await jest.advanceTimersByTimeAsync(5_000);
    expect(coordinator.getState().countdownSeconds).toBe(5);

    coordinator.refresh();
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    expect(coordinator.getState().countdownSeconds).toBe(10);

    await jest.advanceTimersByTimeAsync(9_000);
    expect(coordinator.getState().countdownSeconds).toBe(1);
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(fetchSnapshot).toHaveBeenCalledTimes(3);

    coordinator.stop();
  });

  it('caches services metadata and retries loading them on manual refresh after an error', async () => {
    const service = makeService();
    const fetchServices = jest
      .fn<Promise<CounterService[]>, [{ signal: AbortSignal }]>()
      .mockRejectedValueOnce(new Error('Không thể tải danh mục dịch vụ. Vui lòng thử lại.'))
      .mockResolvedValueOnce([service]);
    const { coordinator } = createCoordinator({ fetchServices });

    coordinator.start();
    await flushPromises();
    expect(coordinator.getState().services).toEqual([]);
    expect(coordinator.getState().servicesError).toBe(
      'Không thể tải danh mục dịch vụ. Vui lòng thử lại.'
    );

    coordinator.refresh();
    await flushPromises();
    expect(fetchServices).toHaveBeenCalledTimes(2);
    expect(coordinator.getState().services).toEqual([service]);
    expect(coordinator.getState().servicesError).toBeNull();

    await jest.advanceTimersByTimeAsync(20_000);
    expect(fetchServices).toHaveBeenCalledTimes(2);

    coordinator.stop();
  });

  it('uses a Vietnamese fallback for snapshot and service errors with empty messages', async () => {
    const fetchSnapshot = jest
      .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
      .mockRejectedValue('offline');
    const fetchServices = jest
      .fn<Promise<CounterService[]>, [{ signal: AbortSignal }]>()
      .mockRejectedValue(new Error('   '));
    const { coordinator } = createCoordinator({ fetchSnapshot, fetchServices });

    coordinator.start();
    await flushPromises();

    expect(coordinator.getState().error).toBe('Không thể tải bảng điều phối. Vui lòng thử lại.');
    expect(coordinator.getState().servicesError).toBe(
      'Không thể tải danh mục dịch vụ. Vui lòng thử lại.'
    );

    coordinator.stop();
  });

  it('retains the previous snapshot on a later failed refresh', async () => {
    const snapshot = makeSnapshot();
    const fetchSnapshot = jest
      .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
      .mockResolvedValueOnce(snapshot)
      .mockRejectedValueOnce(new Error('Mất kết nối tạm thời'));
    const { coordinator } = createCoordinator({ fetchSnapshot });

    coordinator.start();
    await flushPromises();
    expect(coordinator.getState().snapshot).toBe(snapshot);

    coordinator.refresh();
    await flushPromises();
    expect(coordinator.getState().snapshot).toBe(snapshot);
    expect(coordinator.getState().error).toBe('Mất kết nối tạm thời');

    coordinator.stop();
  });

  it('switches service scope, aborts stale requests, and discards the stale response', async () => {
    const first = createDeferred<CounterSnapshot>();
    const second = createDeferred<CounterSnapshot>();
    const fetchSnapshot = jest
      .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { coordinator } = createCoordinator({ fetchSnapshot });

    coordinator.start();
    await flushPromises();
    const firstSignal = fetchSnapshot.mock.calls[0]?.[0]?.signal;
    expect(firstSignal?.aborted).toBe(false);

    coordinator.setServiceId('svc-2');
    coordinator.setServiceId('svc-2');
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    expect(fetchSnapshot.mock.calls[1]?.[0]?.serviceId).toBe('svc-2');
    expect(firstSignal?.aborted).toBe(true);

    first.resolve(makeSnapshot('2026-12-20T10:00:00Z'));
    await flushPromises();
    expect(coordinator.getState().snapshot).toBeNull();

    second.resolve(makeSnapshot('2026-12-20T10:00:01Z'));
    await flushPromises();
    expect(coordinator.getState().snapshot?.serverTimeUtc).toBe('2026-12-20T10:00:01Z');
    expect(coordinator.getState().isRefreshing).toBe(false);

    coordinator.stop();
  });

  it('drops aborted or post-stop results without emitting stale state', async () => {
    const pending = createDeferred<CounterSnapshot>();
    const fetchSnapshot = jest
      .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
      .mockReturnValue(pending.promise);
    const onChange = jest.fn();
    const { coordinator } = createCoordinator({ fetchSnapshot, onChange });

    coordinator.start();
    await flushPromises();
    const signal = fetchSnapshot.mock.calls[0]?.[0]?.signal;
    coordinator.stop();
    expect(signal?.aborted).toBe(true);

    const callsAfterStop = onChange.mock.calls.length;
    pending.resolve(makeSnapshot());
    await flushPromises();
    expect(onChange.mock.calls.length).toBe(callsAfterStop);
    expect(coordinator.getState().snapshot).toBeNull();
  });

  it('reconciles a post-mutation refresh that arrives while an older snapshot fetch is in flight', async () => {
    const first = createDeferred<CounterSnapshot>();
    const second = createDeferred<CounterSnapshot>();
    const fetchSnapshot = jest
      .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { coordinator } = createCoordinator({ fetchSnapshot });

    coordinator.start();
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    coordinator.beginMutation();
    coordinator.endMutation();
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    first.resolve(makeSnapshot('2026-12-20T10:00:00Z'));
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);

    second.resolve(makeSnapshot('2026-12-20T10:00:05Z'));
    await flushPromises();
    expect(coordinator.getState().snapshot?.serverTimeUtc).toBe('2026-12-20T10:00:05Z');

    coordinator.stop();
  });

  it('ignores no-op lifecycle calls before start and after stop', async () => {
    const { coordinator, fetchSnapshot, fetchServices } = createCoordinator();
    coordinator.stop();
    coordinator.refresh();
    coordinator.setServiceId('svc-2');
    expect(fetchSnapshot).not.toHaveBeenCalled();
    expect(fetchServices).not.toHaveBeenCalled();

    coordinator.start();
    await flushPromises();
    const calls = fetchSnapshot.mock.calls.length;
    coordinator.stop();
    coordinator.stop();
    coordinator.refresh();
    coordinator.setServiceId('svc-3');
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(calls);
  });

  it('aborts in-flight services loading on stop without emitting stale errors or data', async () => {
    const pendingSuccess = createDeferred<CounterService[]>();
    const onChange = jest.fn();
    const { coordinator } = createCoordinator({
      fetchServices: jest
        .fn<Promise<CounterService[]>, [{ signal: AbortSignal }]>()
        .mockReturnValueOnce(pendingSuccess.promise),
      onChange,
    });
    coordinator.start();
    await flushPromises();
    coordinator.stop();
    const callsAfterStop = onChange.mock.calls.length;
    pendingSuccess.resolve([makeService()]);
    await flushPromises();
    expect(coordinator.getState().services).toEqual([]);
    expect(onChange.mock.calls.length).toBe(callsAfterStop);

    const pendingFailure = createDeferred<CounterService[]>();
    const { coordinator: failing, fetchServices } = createCoordinator({
      fetchServices: jest
        .fn<Promise<CounterService[]>, [{ signal: AbortSignal }]>()
        .mockReturnValueOnce(pendingFailure.promise),
    });
    failing.start();
    await flushPromises();
    failing.stop();
    pendingFailure.reject(new Error('aborted'));
    await flushPromises();
    expect(fetchServices).toHaveBeenCalledTimes(1);
    expect(failing.getState().servicesError).toBeNull();
  });

  it('marks a forced refresh while a mutation is active as pending', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();

    coordinator.beginMutation();
    coordinator.refresh();
    coordinator.refresh({ ensureFresh: true });
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    coordinator.endMutation();
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);

    coordinator.stop();
  });

  it('does not start a duplicate services load while a retry is already in flight', async () => {
    const service = makeService();
    const retry = createDeferred<CounterService[]>();
    const fetchServices = jest
      .fn<Promise<CounterService[]>, [{ signal: AbortSignal }]>()
      .mockRejectedValueOnce(new Error('Lỗi tạm thời'))
      .mockReturnValueOnce(retry.promise);
    const { coordinator } = createCoordinator({ fetchServices });

    coordinator.start();
    await flushPromises();
    coordinator.refresh();
    expect(fetchServices).toHaveBeenCalledTimes(2);
    coordinator.refresh();
    expect(fetchServices).toHaveBeenCalledTimes(2);

    retry.resolve([service]);
    await flushPromises();
    expect(coordinator.getState().services).toEqual([service]);

    coordinator.stop();
  });

  it('ignores a stale failed snapshot request aborted by a service scope switch', async () => {
    const first = createDeferred<CounterSnapshot>();
    const second = createDeferred<CounterSnapshot>();
    const fetchSnapshot = jest
      .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const { coordinator } = createCoordinator({ fetchSnapshot });

    coordinator.start();
    await flushPromises();
    coordinator.setServiceId('svc-2');
    first.reject(new Error('aborted request'));
    await flushPromises();
    expect(coordinator.getState().error).toBeNull();

    second.resolve(makeSnapshot('2026-12-20T10:00:02Z'));
    await flushPromises();
    expect(coordinator.getState().snapshot?.serverTimeUtc).toBe('2026-12-20T10:00:02Z');

    coordinator.stop();
  });

  it('keeps the timer suspended when a mutation ends while hidden and refreshes when visible', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();
    setVisibility('hidden');

    coordinator.beginMutation();
    coordinator.endMutation();
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    expect(coordinator.getState().countdownSeconds).toBe(10);

    coordinator.stop();
  });

  it('halts polling and ignores focus and visibilitychange events after a 401 snapshot error', async () => {
    const unauthorizedError = new CounterApiError(
      'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      401,
      { errorCode: 'SYS_008' }
    );
    const fetchSnapshot = jest
      .fn<Promise<CounterSnapshot>, [CounterSnapshotFetchInput]>()
      .mockRejectedValueOnce(unauthorizedError)
      .mockResolvedValue(makeSnapshot());
    const { coordinator } = createCoordinator({ fetchSnapshot });

    coordinator.start();
    await flushPromises();

    expect(coordinator.getState().sessionExpired).toBe(true);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(30_000);
    window.dispatchEvent(new Event('focus'));
    setVisibility('hidden');
    setVisibility('visible');
    await flushPromises();

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(coordinator.getState().sessionExpired).toBe(true);

    coordinator.refresh();
    await flushPromises();

    expect(fetchSnapshot).toHaveBeenCalledTimes(2);
    expect(coordinator.getState().sessionExpired).toBe(false);

    coordinator.stop();
  });

  it('halts polling when fetchServices rejects with HTTP 401 and reloads services on manual retry', async () => {
    const unauthorizedError = new CounterApiError(
      'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
      401,
      { errorCode: 'SYS_008' }
    );
    const service = makeService();
    const fetchServices = jest
      .fn<Promise<CounterService[]>, [{ signal: AbortSignal }]>()
      .mockRejectedValueOnce(unauthorizedError)
      .mockResolvedValue([service]);
    const { coordinator, fetchSnapshot } = createCoordinator({ fetchServices });

    coordinator.start();
    await flushPromises();

    expect(coordinator.getState().sessionExpired).toBe(true);
    const snapshotCallsAfterExpiry = fetchSnapshot.mock.calls.length;

    await jest.advanceTimersByTimeAsync(30_000);
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(snapshotCallsAfterExpiry);

    coordinator.refresh();
    await flushPromises();
    expect(coordinator.getState().sessionExpired).toBe(false);
    expect(coordinator.getState().services).toEqual([service]);
    expect(fetchServices).toHaveBeenCalledTimes(2);

    coordinator.stop();
  });

  it('prevents post-mutation refresh when markSessionExpired is called during a mutation', async () => {
    const { coordinator, fetchSnapshot } = createCoordinator();
    coordinator.start();
    await flushPromises();
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    await coordinator.runMutation(async () => {
      coordinator.markSessionExpired();
    });
    await flushPromises();

    expect(coordinator.getState().sessionExpired).toBe(true);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(30_000);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);

    coordinator.stop();
  });
});
