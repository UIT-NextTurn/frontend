import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

import {
  PortalSessionGuard,
  PortalSessionGuardProvider,
  notifyPortalSessionExpired,
  portalSessionNavigator,
} from '@/features/auth/portal-session-guard';
import {
  createMockEventSourceHarness,
  type MockEventSource,
  type MockEventSourceHarness,
} from '@test-support/mock-event-source';

import {
  TENANT_DASHBOARD_STREAM_PATH,
  type TenantDashboardBootstrapResult,
} from './overview-stream';
import type { CounterOvertimeAlert, TenantDashboardOverview } from './overview.schema';
import { overviewQueryKeys, useLiveOverview } from './use-live-overview';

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
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('hydrates overview KPIs and counter overtime alerts from both BFF endpoints once before bootstrapping SSE', async () => {
    const overviewDeferred = createDeferred<Response>();
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/dashboard/overview') {
        return overviewDeferred.promise;
      }
      if (url === '/api/tenant/analytics/service-performance?preset=TODAY') {
        return jsonResponse({ success: true, data: samplePerformance });
      }
      throw new Error(`Unexpected fetch call: ${url}`);
    });
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });
    const onUnauthorized = jest.fn();

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized,
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );

    expect(result.current.isLoading).toBe(true);
    expect(result.current.overview).toBeNull();
    expect(bootstrap).not.toHaveBeenCalled();
    expect(harness.sources).toHaveLength(0);

    overviewDeferred.resolve(jsonResponse({ success: true, data: sampleOverview }));

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await waitFor(() => expect(harness.sources).toHaveLength(1));

    expect(bootstrap).toHaveBeenCalledTimes(1);
    expect(harness.sources[0]?.url).toBe(TENANT_DASHBOARD_STREAM_PATH);
    expect(harness.sources[0]?.withCredentials).toBe(true);
    expect(onUnauthorized).not.toHaveBeenCalled();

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
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(harness.sources).toHaveLength(1));

    const nextOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 99 };
    act(() => {
      const source = latestSource(harness.sources);
      source.emitOpen();
      source.emitEvent(
        'TICKET_ISSUED',
        JSON.stringify({
          eventType: 'TICKET_ISSUED',
          scope: 'TENANT',
          tenantCode: 'pk-alpha',
          occurredAt: '2026-12-05T08:00:00',
          tenantOverview: nextOverview,
        }),
        'boot.1'
      );
    });

    expect(result.current.overview).toEqual(nextOverview);
    expect(result.current.lastEventOccurredAt).toBe('2026-12-05T08:00:00');
  });

  it('ignores invalid, non-tenant, and non-KPI stream events', async () => {
    mockFetchSuccess();
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(harness.sources).toHaveLength(1));

    act(() => {
      const source = latestSource(harness.sources);
      source.emitOpen();
      source.emitEvent(
        'SESSION_REVOKED',
        JSON.stringify({ eventType: 'SESSION_REVOKED' }),
        'boot.1'
      );
    });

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
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.overview).toBeNull();
    expect(result.current.overviewError).toBe(
      'Không thể tải tổng quan vận hành. Vui lòng thử lại.'
    );
    expect(result.current.overviewError).not.toContain('SYS_005');
    expect(result.current.overtimeAlerts).toEqual(sampleAlerts);
    expect(bootstrap).not.toHaveBeenCalled();
    expect(harness.sources).toHaveLength(0);
  });

  it('skips SSE bootstrap when the initial overtime alerts query fails', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/dashboard/overview') {
        return jsonResponse({ success: true, data: sampleOverview });
      }
      return jsonResponse(
        {
          success: false,
          errorCode: 'SYS_005',
          message: 'Không thể tải hiệu suất dịch vụ. Vui lòng thử lại.',
        },
        500
      );
    });
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(result.current.alertsError).not.toBeNull());

    expect(result.current.overview).toEqual(sampleOverview);
    expect(bootstrap).not.toHaveBeenCalled();
    expect(harness.sources).toHaveLength(0);
  });

  it('skips SSE bootstrap when PortalSessionGuard already marks the session expired', async () => {
    mockFetchSuccess();
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    function GuardedWrapper({ children }: { children: ReactNode }) {
      return (
        <QueryClientProvider client={queryClient}>
          <PortalSessionGuardProvider>{children}</PortalSessionGuardProvider>
        </QueryClientProvider>
      );
    }

    const overviewDeferred = createDeferred<Response>();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/tenant/dashboard/overview') {
        return overviewDeferred.promise;
      }
      return jsonResponse({ success: true, data: samplePerformance });
    });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: GuardedWrapper }
    );

    act(() => {
      notifyPortalSessionExpired();
    });

    overviewDeferred.resolve(jsonResponse({ success: true, data: sampleOverview }));
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(bootstrap).not.toHaveBeenCalled();
    expect(harness.sources).toHaveLength(0);
  });

  it('falls back to plain Vietnamese network messages when both fetches reject', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.overviewError).toBe(
      'Không thể kết nối đến nền tảng tổng quan. Vui lòng thử lại.'
    );
    expect(result.current.alertsError).toBe(
      'Không thể kết nối đến nền tảng hiệu suất dịch vụ. Vui lòng thử lại.'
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
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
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
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(harness.sources).toHaveLength(1));

    const liveOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 99 };
    act(() => {
      const source = latestSource(harness.sources);
      source.emitOpen();
      source.emitEvent(
        'TICKET_ISSUED',
        JSON.stringify({
          eventType: 'TICKET_ISSUED',
          scope: 'TENANT',
          tenantCode: 'pk-alpha',
          occurredAt: '2026-12-05T08:00:00',
          tenantOverview: liveOverview,
        }),
        'boot.1'
      );
    });
    expect(result.current.overview).toEqual(liveOverview);
    expect(result.current.lastEventOccurredAt).toBe('2026-12-05T08:00:00');

    act(() => {
      latestSource(harness.sources).emitEvent(
        'SESSION_REVOKED',
        JSON.stringify({ eventType: 'SESSION_REVOKED' }),
        'boot.2'
      );
    });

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
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(harness.sources).toHaveLength(1));

    const liveOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 99 };
    act(() => {
      const source = latestSource(harness.sources);
      source.emitOpen();
      source.emitEvent(
        'TICKET_ISSUED',
        JSON.stringify({
          eventType: 'TICKET_ISSUED',
          scope: 'TENANT',
          tenantCode: 'pk-alpha',
          occurredAt: '2026-12-05T08:00:00',
          tenantOverview: liveOverview,
        }),
        'boot.1'
      );
    });
    expect(result.current.overview?.totalTickets).toBe(99);

    act(() => {
      result.current.refresh();
    });

    await waitFor(() => expect(result.current.overview).toEqual(freshOverview));
    await waitFor(() => expect(harness.sources).toHaveLength(2));
    expect(result.current.lastEventOccurredAt).toBeNull();

    const laterOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 123 };
    act(() => {
      const source = latestSource(harness.sources);
      source.emitOpen();
      source.emitEvent(
        'TICKET_SERVING',
        JSON.stringify({
          eventType: 'TICKET_SERVING',
          scope: 'TENANT',
          tenantCode: 'pk-alpha',
          occurredAt: '2026-12-05T09:00:00',
          tenantOverview: laterOverview,
        }),
        'boot.2'
      );
    });

    expect(result.current.overview).toEqual(laterOverview);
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
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(harness.sources).toHaveLength(1));

    const liveOverview: TenantDashboardOverview = { ...sampleOverview, totalTickets: 99 };
    act(() => {
      const source = latestSource(harness.sources);
      source.emitOpen();
      source.emitEvent(
        'TICKET_ISSUED',
        JSON.stringify({
          eventType: 'TICKET_ISSUED',
          scope: 'TENANT',
          tenantCode: 'pk-alpha',
          occurredAt: '2026-12-05T08:00:00',
          tenantOverview: liveOverview,
        }),
        'boot.1'
      );
    });
    expect(result.current.overview?.totalTickets).toBe(99);

    act(() => {
      result.current.refresh();
    });

    await waitFor(() =>
      expect(result.current.overviewError).toBe(
        'Không thể kết nối đến nền tảng tổng quan. Vui lòng thử lại.'
      )
    );
    expect(result.current.lastEventOccurredAt).toBeNull();
  });

  it('manual refresh resets the SSE guard and refetches both endpoints exactly once', async () => {
    const fetchSpy = mockFetchSuccess();
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(harness.sources).toHaveLength(1));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(bootstrap).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.refresh();
    });

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(bootstrap).toHaveBeenCalledTimes(2));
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
    const harness = createMockEventSourceHarness();
    const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

    const { result } = renderHook(
      () =>
        useLiveOverview('pk-alpha', {
          bootstrap,
          onUnauthorized: jest.fn(),
          eventSourceFactory: harness.factory,
        }),
      { wrapper: createWrapper() }
    );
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

  describe('ISS-005 §5 SSE lifecycle and recovery integration', () => {
    beforeEach(() => {
      jest.useFakeTimers();
      mockFetchSuccess();
    });

    it('invokes onUnauthorized override on an initial 401 and never opens a stream', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unauthorized' });
      const onUnauthorized = jest.fn();

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized,
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
      );

      await flushStreamWork();

      expect(onUnauthorized).toHaveBeenCalledTimes(1);
      expect(result.current).toMatchObject({
        connectionState: 'lost',
        connectionLabel: 'disconnected',
      });
      expect(harness.sources).toHaveLength(0);
    });

    it('notifies PortalSessionGuard by default on an initial 401 for a single expiry redirect', async () => {
      const assignSpy = jest.spyOn(portalSessionNavigator, 'assign').mockImplementation(() => {});
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unauthorized' });
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      function GuardedWrapper({ children }: { children: ReactNode }) {
        return (
          <QueryClientProvider client={queryClient}>
            <PortalSessionGuard portal="tenant" tenantCode="pk-alpha">
              {children}
            </PortalSessionGuard>
          </QueryClientProvider>
        );
      }

      renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            eventSourceFactory: harness.factory,
          }),
        { wrapper: GuardedWrapper }
      );

      await flushStreamWork();

      expect(assignSpy).toHaveBeenCalledTimes(1);
      expect(assignSpy).toHaveBeenCalledWith(
        expect.stringContaining('/login?reason=expired&tenantCode=pk-alpha')
      );
      expect(harness.sources).toHaveLength(0);
    });

    it('settles an initial 403 to lost without automatic recovery', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'rejected' });
      const onUnauthorized = jest.fn();

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized,
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
      );

      await flushStreamWork();

      expect(result.current).toMatchObject({
        connectionState: 'lost',
        connectionLabel: 'disconnected',
      });
      expect(onUnauthorized).not.toHaveBeenCalled();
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

      renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized: jest.fn(),
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized: jest.fn(),
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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
      expect(result.current).toMatchObject({
        connectionState: 'lost',
        connectionLabel: 'disconnected',
      });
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
      expect(result.current).toMatchObject({
        connectionState: 'live',
        connectionLabel: 'syncing',
      });
    });

    it('re-bootstraps and opens a fresh authenticated stream after a CLOSED connection', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

      renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized: jest.fn(),
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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
      const onUnauthorized = jest.fn();

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized,
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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

      expect(result.current).toMatchObject({
        connectionState: 'lost',
        connectionLabel: 'disconnected',
      });
      expect(harness.sources).toHaveLength(1);
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
    });

    it('settles a recovery 403 to lost without another stream', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest
        .fn()
        .mockResolvedValueOnce({ outcome: 'ready' })
        .mockResolvedValueOnce({ outcome: 'rejected' });
      const onUnauthorized = jest.fn();

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized,
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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

      expect(result.current).toMatchObject({
        connectionState: 'lost',
        connectionLabel: 'disconnected',
      });
      expect(harness.sources).toHaveLength(1);
      expect(onUnauthorized).not.toHaveBeenCalled();
    });

    it('retries a recovery 429 once after the clamped Retry-After', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest
        .fn()
        .mockResolvedValueOnce({ outcome: 'ready' })
        .mockResolvedValueOnce({ outcome: 'rate-limited', retryAfterMs: 7_000 })
        .mockResolvedValueOnce({ outcome: 'ready' });

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized: jest.fn(),
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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
      expect(result.current.connectionState).toBe('reconnecting');
    });

    it('closes the active source, re-bootstraps, and opens a cold-start source on SESSION_REVOKED', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'ready' });

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized: jest.fn(),
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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
      expect(result.current.connectionState).toBe('reconnecting');
    });

    it('routes a revoked session 401 to login without opening another source', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest
        .fn()
        .mockResolvedValueOnce({ outcome: 'ready' })
        .mockResolvedValueOnce({ outcome: 'unauthorized' });
      const onUnauthorized = jest.fn();

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized,
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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
      expect(onUnauthorized).toHaveBeenCalledTimes(1);
      expect(result.current).toMatchObject({
        connectionState: 'lost',
        connectionLabel: 'disconnected',
      });
    });

    it('keeps the disconnected badge after Làm mới until the fresh source opens', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unavailable' });

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized: jest.fn(),
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
      );

      await flushStreamWork();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(7_000);
      });
      await flushStreamWork();

      expect(result.current).toMatchObject({
        connectionState: 'lost',
        connectionLabel: 'disconnected',
      });

      bootstrap.mockResolvedValue({ outcome: 'ready' });
      act(() => {
        result.current.refresh();
      });

      expect(result.current).toMatchObject({
        connectionState: 'lost',
        connectionLabel: 'disconnected',
      });

      await flushStreamWork();

      expect(harness.sources).toHaveLength(1);
      expect(result.current).toMatchObject({
        connectionState: 'reconnecting',
        connectionLabel: 'disconnected',
      });

      act(() => {
        latestSource(harness.sources).emitOpen();
      });

      expect(result.current).toMatchObject({
        connectionState: 'live',
        connectionLabel: 'syncing',
      });
    });

    it('cancels the pending 60 s timer on manual refresh and opens a fresh stream', async () => {
      const harness = createMockEventSourceHarness();
      const bootstrap = jest.fn().mockResolvedValue({ outcome: 'unavailable' });

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized: jest.fn(),
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
      );

      await flushStreamWork();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(7_000);
      });
      await flushStreamWork();

      expect(result.current.connectionState).toBe('lost');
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
      const onUnauthorized = jest.fn();

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized,
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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

      expect(onUnauthorized).not.toHaveBeenCalled();
      expect(result.current.connectionState).not.toBe('lost');
      expect(harness.sources).toHaveLength(0);

      await act(async () => {
        fresh.resolve({ outcome: 'ready' });
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(onUnauthorized).not.toHaveBeenCalled();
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
      const onUnauthorized = jest.fn();

      const { result } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized,
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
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
      expect(result.current.connectionState).toBe('live');

      await act(async () => {
        recovery.resolve({ outcome: 'unauthorized' });
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(onUnauthorized).not.toHaveBeenCalled();
      expect(harness.sources).toHaveLength(2);
      expect(result.current.connectionState).toBe('live');
    });

    it('ignores refresh and bootstrap completions after unmount', async () => {
      const harness = createMockEventSourceHarness();
      const pending = createDeferred<TenantDashboardBootstrapResult>();
      const bootstrap = jest
        .fn()
        .mockResolvedValueOnce({ outcome: 'ready' })
        .mockReturnValueOnce(pending.promise);

      const { result, unmount } = renderHook(
        () =>
          useLiveOverview('pk-alpha', {
            bootstrap,
            onUnauthorized: jest.fn(),
            eventSourceFactory: harness.factory,
          }),
        { wrapper: createWrapper() }
      );

      await flushStreamWork();
      const refresh = result.current.refresh;
      act(() => {
        refresh();
      });
      unmount();

      await act(async () => {
        pending.resolve({ outcome: 'ready' });
        await jest.advanceTimersByTimeAsync(0);
      });

      expect(harness.sources).toHaveLength(1);
      expect(harness.sources[0]?.closed).toBe(true);

      refresh();
      expect(bootstrap).toHaveBeenCalledTimes(2);
    });
  });
});
