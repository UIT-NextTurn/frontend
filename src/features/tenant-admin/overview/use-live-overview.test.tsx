import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import {
  useTenantDashboardStream,
  type TenantDashboardStreamResult,
} from '@/features/dashboard/use-tenant-dashboard-stream';
import type { SseLifecycleEvent } from '@/lib/sse/lifecycle';

import type { CounterOvertimeAlert, TenantDashboardOverview } from './overview.schema';
import { overviewQueryKeys, useLiveOverview } from './use-live-overview';

jest.mock('@/features/dashboard/use-tenant-dashboard-stream', () => ({
  useTenantDashboardStream: jest.fn(),
}));

const mockedUseTenantDashboardStream = jest.mocked(useTenantDashboardStream);

const sampleOverview: TenantDashboardOverview = {
  workDate: '2026-12-05',
  generatedAt: '2026-12-05T07:33:16.224845962',
  totalTickets: 42,
  appointmentTickets: 17,
  walkInTickets: 25,
  completedTickets: 30,
  waitingTickets: 4,
  servingTickets: 2,
  noShowTickets: 3,
  totalAppointments: 20,
  cancelledAppointments: 1,
  noShowRate: 12.5,
  cancellationRate: 5,
  noShowSeverity: 'YELLOW',
  avgServeMinutes: 18,
  avgCsatRating: 4.6,
  totalFeedbacksToday: 9,
};

const sampleAlerts: CounterOvertimeAlert[] = [
  {
    counterKey: 'counter:Quầy 02',
    counterLabel: 'Quầy 02',
    providerId: 'staff-1',
    providerName: 'Bác sĩ Lan',
    serviceName: 'Khám tổng quát',
    consecutiveOvertimeCount: 3,
    standardDurationMinutes: 15,
    thresholdMinutes: 30,
    lastTicketCode: 'A-015',
    lastActualMinutes: 25,
    severity: 'YELLOW',
  },
];

const samplePerformance = {
  fromDate: '2026-12-05',
  toDate: '2026-12-05',
  serviceId: null,
  staffId: null,
  totalCompletedServed: 30,
  overallAvgServeMinutes: 18,
  hourlyServeTrend: [],
  serviceVariances: [],
  staffLeaderboard: [],
  counterOvertimeAlerts: sampleAlerts,
};

function makeStream(
  overrides: Partial<TenantDashboardStreamResult> = {}
): TenantDashboardStreamResult {
  return {
    state: 'live',
    label: 'syncing',
    lastEvent: null,
    refresh: jest.fn(),
    ...overrides,
  };
}

function makeSseEvent(
  eventName: string,
  payload: unknown,
  overrides: Partial<SseLifecycleEvent> = {}
): SseLifecycleEvent {
  return {
    eventName,
    payload,
    lastEventId: 'boot.1',
    cursor: null,
    isReset: false,
    resetReason: null,
    bootIdChanged: false,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function mockFetchSuccess(): jest.SpiedFunction<typeof fetch> {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url === '/api/tenant/dashboard/overview') {
      return jsonResponse({ success: true, data: sampleOverview });
    }
    if (url === '/api/tenant/analytics/service-performance?preset=TODAY') {
      return jsonResponse({ success: true, data: samplePerformance });
    }
    throw new Error(`Unexpected fetch call: ${url}`);
  });
}

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('useLiveOverview', () => {
  beforeEach(() => {
    mockedUseTenantDashboardStream.mockReset();
    mockedUseTenantDashboardStream.mockReturnValue(makeStream());
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('hydrates overview KPIs and counter overtime alerts from both BFF endpoints once', async () => {
    const fetchSpy = mockFetchSuccess();

    const { result } = renderHook(() => useLiveOverview('pk-alpha'), { wrapper: createWrapper() });

    expect(result.current.isLoading).toBe(true);
    expect(result.current.overview).toBeNull();
    expect(mockedUseTenantDashboardStream).toHaveBeenCalledWith({ enabled: false });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await waitFor(() =>
      expect(mockedUseTenantDashboardStream).toHaveBeenLastCalledWith({ enabled: true })
    );

    expect(result.current.overview).toEqual(sampleOverview);
    expect(result.current.overtimeAlerts).toEqual(sampleAlerts);
    expect(result.current.overviewError).toBeNull();
    expect(result.current.alertsError).toBeNull();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/tenant/dashboard/overview',
      expect.objectContaining({ method: 'GET', cache: 'no-store' })
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/tenant/analytics/service-performance?preset=TODAY',
      expect.objectContaining({ method: 'GET', cache: 'no-store' })
    );
  });

  it('replaces KPI state when a DashboardSseEventResponse event arrives', async () => {
    mockFetchSuccess();

    const { result, rerender } = renderHook(() => useLiveOverview('pk-alpha'), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.overview).not.toBeNull());

    const nextOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 99 };
    const event = makeSseEvent('TICKET_ISSUED', {
      eventType: 'TICKET_ISSUED',
      scope: 'TENANT',
      tenantCode: 'pk-alpha',
      occurredAt: '2026-12-05T08:00:00',
      tenantOverview: nextOverview,
    });

    mockedUseTenantDashboardStream.mockReturnValue(makeStream({ lastEvent: event }));
    rerender();

    await waitFor(() => expect(result.current.overview).toEqual(nextOverview));
    expect(result.current.lastEventOccurredAt).toBe('2026-12-05T08:00:00');
  });

  it('ignores invalid, non-tenant, and non-KPI stream events', async () => {
    mockFetchSuccess();

    const { result, rerender } = renderHook(() => useLiveOverview('pk-alpha'), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.overview).not.toBeNull());

    mockedUseTenantDashboardStream.mockReturnValue(
      makeStream({
        lastEvent: makeSseEvent('SESSION_REVOKED', { eventType: 'SESSION_REVOKED' }),
      })
    );
    rerender();

    expect(result.current.overview).toEqual(sampleOverview);
    expect(result.current.lastEventOccurredAt).toBeNull();
  });

  it('translates a BFF error envelope into a Vietnamese overview error without raw error codes', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/dashboard/overview') {
        return jsonResponse(
          {
            success: false,
            errorCode: 'SYS_005',
            message: 'Không thể tải tổng quan vận hành. Vui lòng thử lại.',
          },
          500
        );
      }
      return jsonResponse({ success: true, data: samplePerformance });
    });

    const { result } = renderHook(() => useLiveOverview('pk-alpha'), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.overview).toBeNull();
    expect(result.current.overviewError).toBe(
      'Không thể tải tổng quan vận hành. Vui lòng thử lại.'
    );
    expect(result.current.overviewError).not.toContain('SYS_005');
    expect(result.current.overtimeAlerts).toEqual(sampleAlerts);
  });

  it('falls back to plain Vietnamese network messages when both fetches reject', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const { result } = renderHook(() => useLiveOverview('pk-alpha'), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.overviewError).toBe(
      'Không thể kết nối đến hệ thống tổng quan. Vui lòng thử lại.'
    );
    expect(result.current.alertsError).toBe(
      'Không thể kết nối đến hệ thống hiệu suất dịch vụ. Vui lòng thử lại.'
    );
  });

  it('rejects malformed overview and performance payloads with Vietnamese messages', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/dashboard/overview') {
        return jsonResponse({ success: true, data: { totalTickets: 'bad' } });
      }
      return jsonResponse({ success: true, data: { totalCompletedServed: 'bad' } });
    });

    const { result } = renderHook(() => useLiveOverview('pk-alpha'), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.overviewError).toBe(
      'Dữ liệu tổng quan vận hành trả về không hợp lệ. Vui lòng thử lại.'
    );
    expect(result.current.alertsError).toBe(
      'Dữ liệu hiệu suất dịch vụ trả về không hợp lệ. Vui lòng thử lại.'
    );
  });

  it('keeps the latest KPI projection when a non-KPI SESSION_REVOKED event arrives', async () => {
    mockFetchSuccess();

    const { result, rerender } = renderHook(() => useLiveOverview('pk-alpha'), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.overview).toEqual(sampleOverview));

    const liveOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 99 };
    const kpiEvent = makeSseEvent('TICKET_ISSUED', {
      eventType: 'TICKET_ISSUED',
      scope: 'TENANT',
      tenantCode: 'pk-alpha',
      occurredAt: '2026-12-05T08:00:00',
      tenantOverview: liveOverview,
    });
    mockedUseTenantDashboardStream.mockReturnValue(makeStream({ lastEvent: kpiEvent }));
    rerender();
    await waitFor(() => expect(result.current.overview).toEqual(liveOverview));
    expect(result.current.lastEventOccurredAt).toBe('2026-12-05T08:00:00');

    mockedUseTenantDashboardStream.mockReturnValue(
      makeStream({
        lastEvent: makeSseEvent('SESSION_REVOKED', { eventType: 'SESSION_REVOKED' }),
      })
    );
    rerender();

    expect(result.current.overview).toEqual(liveOverview);
    expect(result.current.lastEventOccurredAt).toBe('2026-12-05T08:00:00');
    expect(result.current.overviewError).toBeNull();
  });

  it('lets manual refresh replace live KPI state with fresh REST data until a new KPI event arrives', async () => {
    const freshOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 77 };
    let overviewRequestCount = 0;
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/dashboard/overview') {
        overviewRequestCount += 1;
        return jsonResponse({
          success: true,
          data: overviewRequestCount === 1 ? sampleOverview : freshOverview,
        });
      }
      if (url === '/api/tenant/analytics/service-performance?preset=TODAY') {
        return jsonResponse({ success: true, data: samplePerformance });
      }
      throw new Error(`Unexpected fetch call: ${url}`);
    });

    const { result, rerender } = renderHook(() => useLiveOverview('pk-alpha'), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.overview).toEqual(sampleOverview));

    const liveOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 99 };
    mockedUseTenantDashboardStream.mockReturnValue(
      makeStream({
        lastEvent: makeSseEvent('TICKET_ISSUED', {
          eventType: 'TICKET_ISSUED',
          scope: 'TENANT',
          tenantCode: 'pk-alpha',
          occurredAt: '2026-12-05T08:00:00',
          tenantOverview: liveOverview,
        }),
      })
    );
    rerender();
    await waitFor(() => expect(result.current.overview?.totalTickets).toBe(99));

    act(() => {
      result.current.refresh();
    });

    await waitFor(() => expect(result.current.overview).toEqual(freshOverview));
    expect(result.current.lastEventOccurredAt).toBeNull();

    const laterOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 123 };
    mockedUseTenantDashboardStream.mockReturnValue(
      makeStream({
        lastEvent: makeSseEvent('TICKET_SERVING', {
          eventType: 'TICKET_SERVING',
          scope: 'TENANT',
          tenantCode: 'pk-alpha',
          occurredAt: '2026-12-05T09:00:00',
          tenantOverview: laterOverview,
        }),
      })
    );
    rerender();

    await waitFor(() => expect(result.current.overview).toEqual(laterOverview));
    expect(result.current.lastEventOccurredAt).toBe('2026-12-05T09:00:00');
  });

  it('surfaces a REST error on manual refresh after an SSE update instead of hiding it', async () => {
    let overviewRequestCount = 0;
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/dashboard/overview') {
        overviewRequestCount += 1;
        if (overviewRequestCount === 1) {
          return jsonResponse({ success: true, data: sampleOverview });
        }
        throw new TypeError('Failed to fetch');
      }
      if (url === '/api/tenant/analytics/service-performance?preset=TODAY') {
        return jsonResponse({ success: true, data: samplePerformance });
      }
      throw new Error(`Unexpected fetch call: ${url}`);
    });

    const { result, rerender } = renderHook(() => useLiveOverview('pk-alpha'), {
      wrapper: createWrapper(),
    });
    await waitFor(() => expect(result.current.overview).toEqual(sampleOverview));

    const liveOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 99 };
    mockedUseTenantDashboardStream.mockReturnValue(
      makeStream({
        lastEvent: makeSseEvent('TICKET_ISSUED', {
          eventType: 'TICKET_ISSUED',
          scope: 'TENANT',
          tenantCode: 'pk-alpha',
          occurredAt: '2026-12-05T08:00:00',
          tenantOverview: liveOverview,
        }),
      })
    );
    rerender();
    await waitFor(() => expect(result.current.overview?.totalTickets).toBe(99));

    act(() => {
      result.current.refresh();
    });

    await waitFor(() =>
      expect(result.current.overviewError).toBe(
        'Không thể kết nối đến hệ thống tổng quan. Vui lòng thử lại.'
      )
    );
    expect(result.current.lastEventOccurredAt).toBeNull();
  });

  it('manual refresh resets the SSE guard and refetches both endpoints exactly once', async () => {
    const refresh = jest.fn();
    mockedUseTenantDashboardStream.mockReturnValue(makeStream({ refresh }));
    const fetchSpy = mockFetchSuccess();

    const { result } = renderHook(() => useLiveOverview('pk-alpha'), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    act(() => {
      result.current.refresh();
    });

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(4));
    expect(refresh).toHaveBeenCalledTimes(1);
    const overviewCalls = fetchSpy.mock.calls.filter(
      ([input]) => String(input) === '/api/tenant/dashboard/overview'
    );
    const performanceCalls = fetchSpy.mock.calls.filter(
      ([input]) => String(input) === '/api/tenant/analytics/service-performance?preset=TODAY'
    );
    expect(overviewCalls).toHaveLength(2);
    expect(performanceCalls).toHaveLength(2);
  });

  it('never starts background REST polling after hydration', async () => {
    jest.useFakeTimers();
    const fetchSpy = mockFetchSuccess();

    const { result } = renderHook(() => useLiveOverview('pk-alpha'), { wrapper: createWrapper() });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10);
    });

    expect(result.current.isLoading).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5 * 60_000);
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('exposes the connection snapshot from the TRK-02 stream', async () => {
    mockedUseTenantDashboardStream.mockReturnValue(
      makeStream({ state: 'lost', label: 'disconnected' })
    );
    mockFetchSuccess();

    const { result } = renderHook(() => useLiveOverview('pk-alpha'), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.connectionState).toBe('lost');
    expect(result.current.connectionLabel).toBe('disconnected');
  });

  it('scopes overview query keys by tenant slug to prevent cross-tenant cache bleed', () => {
    expect(overviewQueryKeys.overview('pk-alpha')).toEqual([
      'tenant-admin-overview',
      'pk-alpha',
      'overview',
    ]);
    expect(overviewQueryKeys.todayServicePerformance('pk-alpha')).toEqual([
      'tenant-admin-overview',
      'pk-alpha',
      'service-performance',
      'TODAY',
    ]);
    expect(overviewQueryKeys.overview('pk-alpha')).not.toEqual(
      overviewQueryKeys.overview('pk-beta')
    );
  });
});
