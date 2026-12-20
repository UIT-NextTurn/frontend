import { act, renderHook, waitFor } from '@testing-library/react';

import { fetchCounterServices, fetchCounterSnapshot } from './counter-api';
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

function makeSnapshot(serviceId = 'svc-1'): CounterSnapshot {
  return {
    board: {
      workDate: '2026-12-20',
      serviceId,
      waitingTickets: [],
      callingTickets: [],
      servingTickets: [],
      completedTickets: [],
      specialists: [],
    },
    appointments: [],
    tickets: [],
    serverTimeUtc: '2026-12-20T10:00:00.000Z',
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

describe('useCounterSnapshot', () => {
  beforeEach(() => {
    mockedFetchSnapshot.mockResolvedValue(makeSnapshot());
    mockedFetchServices.mockResolvedValue([service]);
  });

  afterEach(() => {
    mockedFetchSnapshot.mockReset();
    mockedFetchServices.mockReset();
  });

  it('loads the shared snapshot and services, exposes the countdown, and refetches on demand', async () => {
    const { result, unmount } = renderHook(() => useCounterSnapshot('svc-1'));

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

  it('refetches when the service scope changes', async () => {
    const { result, rerender, unmount } = renderHook(
      ({ serviceId }: { serviceId: string | null }) => useCounterSnapshot(serviceId),
      { initialProps: { serviceId: 'svc-1' as string | null } }
    );

    await waitFor(() => {
      expect(result.current.snapshot?.board.serviceId).toBe('svc-1');
    });

    mockedFetchSnapshot.mockResolvedValue(makeSnapshot('svc-2'));
    rerender({ serviceId: 'svc-2' });

    await waitFor(() => {
      expect(result.current.snapshot?.board.serviceId).toBe('svc-2');
    });
    expect(mockedFetchSnapshot).toHaveBeenLastCalledWith('svc-2', expect.any(AbortSignal));

    unmount();
  });
});
