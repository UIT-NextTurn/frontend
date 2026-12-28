import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';
import { PortalSessionGuard, portalSessionNavigator } from '@/features/auth/portal-session-guard';
import { PlatformOverviewScreen } from './platform-overview-screen';

let chartCanvasRenderCount = 0;

jest.mock('@/features/shared/admin-chart-primitives', () => {
  const actual = jest.requireActual<typeof import('@/features/shared/admin-chart-primitives')>(
    '@/features/shared/admin-chart-primitives'
  );
  return {
    ...actual,
    AdminChartCanvas: (props: Parameters<typeof actual.AdminChartCanvas>[0]) => {
      chartCanvasRenderCount += 1;
      return actual.AdminChartCanvas(props);
    },
  };
});

function renderOverview() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NuqsTestingAdapter hasMemory>
      <QueryClientProvider client={queryClient}>
        <PlatformOverviewScreen />
      </QueryClientProvider>
    </NuqsTestingAdapter>
  );
}

function makeOverviewResponse(overrides: Record<string, unknown> = {}) {
  return new Response(
    JSON.stringify({
      success: true,
      data: {
        generatedAt: '2026-12-17T08:00:00',
        activeTenants: 5,
        suspendedTenants: 1,
        pendingApprovalTenants: 2,
        totalTenants: 8,
        totalPlatformTicketsToday: 340,
        completedTicketsToday: 290,
        noShowTicketsToday: 12,
        totalActiveUsers: 1250,
        trafficHistoryDays: 7,
        trafficSeries: [
          {
            reportDate: '2026-12-17',
            ticketsIssued: 340,
            ticketsCompleted: 290,
            ticketsNoShow: 12,
          },
        ],
        ...overrides,
      },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  );
}

describe('PlatformOverviewScreen', () => {
  beforeEach(() => {
    chartCanvasRenderCount = 0;
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('renders KPIs, omits zero REJECTED donut slice, switches days range, and refreshes every 60s when visible', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(makeOverviewResponse())
      .mockResolvedValueOnce(makeOverviewResponse({ totalTenants: 10, trafficHistoryDays: 30 }))
      .mockResolvedValueOnce(makeOverviewResponse({ totalTenants: 10, trafficHistoryDays: 30 }));

    renderOverview();

    await waitFor(() => {
      expect(screen.getByText('1250')).toBeInTheDocument();
    });
    expect(screen.getByText('Tài khoản khách hàng')).toBeInTheDocument();
    expect(document.querySelector('[data-legend-status="REJECTED"]')).toBeNull();

    const pendingSlice = document.querySelector('[data-donut-slice="PENDING_APPROVAL"]');
    expect(pendingSlice).toHaveAttribute('fill', 'var(--nt-amber-ink)');
    expect(pendingSlice).not.toHaveAttribute('fill', 'var(--nt-amber-border)');

    const pendingLegendDot = document.querySelector(
      '[data-legend-status="PENDING_APPROVAL"] .rounded-full'
    );
    expect(pendingLegendDot).toHaveClass('bg-nt-amber-ink');
    expect(pendingLegendDot).not.toHaveClass('bg-nt-amber-border');

    // Switch range to 30 days -> derived REJECTED = 10 - 5 - 1 - 2 = 2 appears
    fireEvent.click(screen.getByRole('button', { name: '30 ngày' }));
    await waitFor(() => {
      expect(document.querySelector('[data-legend-status="REJECTED"]')).not.toBeNull();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/admin/overview?days=30',
      expect.objectContaining({ method: 'GET' })
    );

    // Pause when tab is hidden
    const callsBeforeHidden = fetchSpy.mock.calls.length;
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    act(() => {
      jest.advanceTimersByTime(65_000);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(callsBeforeHidden);

    // Resume when tab is visible -> triggers 60s auto-refresh
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(callsBeforeHidden + 1);
    });
  });

  it('supports manual refresh and shows error banner on failure', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, message: 'Lỗi tải tổng quan.' }), {
        status: 500,
      })
    );

    renderOverview();

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Lỗi tải tổng quan.');
    });
  });

  it('shows Vietnamese fallback copy on network errors and non-JSON responses', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('<html>502 Bad Gateway</html>', { status: 502 }));

    renderOverview();

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Không thể kết nối đến nền tảng tổng quan.'
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Không thể tải dữ liệu tổng quan nền tảng. Vui lòng thử lại.'
      );
    });
  });

  it('exposes non-color dashes, distinct point markers, and a semantic data table for the 3-series chart', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(makeOverviewResponse());

    renderOverview();

    await waitFor(() => {
      expect(screen.getByText('1250')).toBeInTheDocument();
    });

    const trafficChart = screen.getByTestId('platform-traffic-chart');
    const lineCurves = Array.from(trafficChart.querySelectorAll('.recharts-line-curve'));
    expect(lineCurves).toHaveLength(3);
    expect(lineCurves[0]).not.toHaveAttribute('stroke-dasharray');
    expect(lineCurves[1]).toHaveAttribute('stroke-dasharray', '6 4');
    expect(lineCurves[2]).toHaveAttribute('stroke-dasharray', '2 3');

    expect(
      trafficChart.querySelectorAll('.recharts-yAxis .recharts-cartesian-axis-tick').length
    ).toBeGreaterThan(0);

    expect(document.querySelectorAll('circle[data-series-marker="issued"]').length).toBeGreaterThan(
      0
    );
    expect(
      document.querySelectorAll('rect[data-series-marker="completed"]').length
    ).toBeGreaterThan(0);
    expect(
      document.querySelectorAll('polygon[data-series-marker="no-show"]').length
    ).toBeGreaterThan(0);

    const table = screen.getByRole('table', {
      name: 'Bảng dữ liệu: Biểu đồ lưu lượng phiếu thứ tự 7 ngày',
    });
    expect(table).toHaveTextContent('2026-12-17');
    expect(table).toHaveTextContent('340');
    expect(table).toHaveTextContent('290');
    expect(table).toHaveTextContent('12');
  });

  it('pauses and resumes the 60s countdown and auto-refresh via aria-pressed toggle with polite announcements', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(makeOverviewResponse())
      .mockResolvedValueOnce(makeOverviewResponse({ totalActiveUsers: 1300 }));

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <LiveAnnouncerProvider>
        <NuqsTestingAdapter hasMemory>
          <QueryClientProvider client={queryClient}>
            <PlatformOverviewScreen />
          </QueryClientProvider>
        </NuqsTestingAdapter>
      </LiveAnnouncerProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('1250')).toBeInTheDocument();
    });

    const countdown = document.querySelector('[data-refresh-countdown="true"]');
    const politeRegion = document.querySelector('[data-live-announcer="polite"]');
    const pauseButton = screen.getByRole('button', { name: 'Tạm dừng tự động làm mới' });
    expect(pauseButton).toHaveAttribute('aria-pressed', 'false');
    expect(countdown).toHaveTextContent('Làm mới sau 60s');

    // Advance 5 seconds before pausing
    act(() => {
      jest.advanceTimersByTime(5_000);
    });
    expect(countdown).toHaveTextContent('Làm mới sau 55s');

    // Pause auto-refresh
    fireEvent.click(pauseButton);
    expect(pauseButton).toHaveAttribute('aria-pressed', 'true');
    expect(pauseButton).toHaveAccessibleName('Tiếp tục tự động làm mới');
    expect(politeRegion).toHaveTextContent('Đã tạm dừng tự động làm mới dữ liệu tổng quan.');

    // Advancing 120s while paused keeps countdown frozen and prevents automatic refetch
    const callsWhilePaused = fetchSpy.mock.calls.length;
    act(() => {
      jest.advanceTimersByTime(120_000);
    });
    expect(countdown).toHaveTextContent('Làm mới sau 55s');
    expect(fetchSpy).toHaveBeenCalledTimes(callsWhilePaused);

    // Resume auto-refresh -> starts a fresh 60s React Query polling cycle
    fireEvent.click(pauseButton);
    expect(pauseButton).toHaveAttribute('aria-pressed', 'false');
    expect(pauseButton).toHaveAccessibleName('Tạm dừng tự động làm mới');
    expect(document.querySelector('[data-refresh-countdown="true"]')).toHaveTextContent(
      'Làm mới sau 60s'
    );
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(politeRegion).toHaveTextContent(
      'Đã tiếp tục tự động làm mới dữ liệu tổng quan sau 60 giây.'
    );

    // Fresh 60s cycle elapses and triggers refetch
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(callsWhilePaused + 1);
    });
  });

  it('does not re-render chart elements on 1-second countdown ticks', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(makeOverviewResponse());

    renderOverview();

    await waitFor(() => {
      expect(screen.getByText('1250')).toBeInTheDocument();
    });

    const countdown = document.querySelector('[data-refresh-countdown="true"]');
    expect(countdown).toHaveTextContent('Làm mới sau 60s');

    const chartRendersBeforeTicks = chartCanvasRenderCount;
    expect(chartRendersBeforeTicks).toBeGreaterThan(0);

    act(() => {
      jest.advanceTimersByTime(5_000);
    });

    expect(countdown).toHaveTextContent('Làm mới sau 55s');
    expect(chartCanvasRenderCount).toBe(chartRendersBeforeTicks);
  });

  it('shows accessible tooltips on line chart via keyboard navigation, dismisses on Escape, and suppresses when table expands', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(makeOverviewResponse());

    renderOverview();

    await waitFor(() => {
      expect(screen.getByText('1250')).toBeInTheDocument();
    });

    const trafficChart = screen.getByTestId('platform-traffic-chart');
    const focusableSurface = trafficChart.querySelector('.recharts-surface[tabindex="0"]');
    expect(focusableSurface).not.toBeNull();

    // Navigate via Recharts accessibilityLayer to the last date (2026-12-17)
    fireEvent.focus(focusableSurface!);
    for (let step = 0; step < 7; step += 1) {
      fireEvent.keyDown(focusableSurface!, { key: 'ArrowRight' });
    }
    const tooltip = screen.getByTestId('traffic-chart-tooltip');
    expect(tooltip).toHaveAttribute('role', 'tooltip');
    expect(tooltip).toHaveTextContent('2026-12-17');
    expect(tooltip).toHaveTextContent('Phát hành');
    expect(tooltip).toHaveTextContent('340');
    expect(tooltip).toHaveTextContent('Hoàn thành');
    expect(tooltip).toHaveTextContent('290');
    expect(tooltip).toHaveTextContent('Vắng mặt');
    expect(tooltip).toHaveTextContent('12');

    // Escape dismisses the tooltip
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('traffic-chart-tooltip')).not.toBeInTheDocument();

    // Subsequent ArrowLeft re-opens tooltip
    fireEvent.keyDown(focusableSurface!, { key: 'ArrowLeft' });
    expect(screen.getByTestId('traffic-chart-tooltip')).toBeInTheDocument();

    // Expanding data table hides chart subtree and suppresses tooltip
    const toggleButtons = screen.getAllByRole('button', { name: 'Xem bảng dữ liệu' });
    fireEvent.click(toggleButtons[0]);
    expect(trafficChart).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByTestId('traffic-chart-tooltip')).not.toBeInTheDocument();
  });

  it('shows accessible tooltips and semantic data table for tenant status donut slices', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(makeOverviewResponse());

    renderOverview();

    await waitFor(() => {
      expect(screen.getByText('1250')).toBeInTheDocument();
    });

    const donutTable = screen.getByRole('table', {
      name: 'Bảng dữ liệu: Biểu đồ trạng thái cơ sở',
    });
    expect(donutTable).toHaveTextContent('Hoạt động');
    expect(donutTable).toHaveTextContent('62.5%');
    expect(donutTable).toHaveTextContent('Chờ phê duyệt');
    expect(donutTable).toHaveTextContent('25%');

    const activeSlice = document.querySelector('[data-donut-slice="ACTIVE"]');
    expect(activeSlice).not.toBeNull();

    // Hover shows ACTIVE label, count (5), and share (5 / 8 = 62.5%)
    fireEvent.mouseOver(activeSlice!);
    const tooltip = screen.getByTestId('donut-chart-tooltip');
    expect(tooltip).toHaveAttribute('role', 'tooltip');
    expect(tooltip).toHaveTextContent('Hoạt động');
    expect(tooltip).toHaveTextContent('5 cơ sở (62.5%)');

    // Escape dismisses tooltip
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('donut-chart-tooltip')).not.toBeInTheDocument();
  });

  it('renders QueryErrorBanner with inline retry on fetch failure and recovers when clicked', async () => {
    let attempts = 0;
    jest.spyOn(global, 'fetch').mockImplementation(async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response(
          JSON.stringify({ success: false, message: 'Lỗi tải tổng quan nền tảng.' }),
          { status: 500, headers: { 'content-type': 'application/json' } }
        );
      }
      return makeOverviewResponse();
    });

    renderOverview();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Lỗi tải tổng quan nền tảng.');

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(attempts).toBe(2);
  });

  it.each([
    { label: 'empty body', response: () => new Response(null, { status: 401 }) },
    {
      label: 'non-JSON body',
      response: () => new Response('<html>401 Unauthorized</html>', { status: 401 }),
    },
  ])(
    'notifies PortalSessionGuard and redirects to /admin/login?reason=expired on HTTP 401 with $label',
    async ({ response }) => {
      const assignSpy = jest.spyOn(portalSessionNavigator, 'assign').mockImplementation(() => {});
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(response());

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      render(
        <NuqsTestingAdapter hasMemory>
          <QueryClientProvider client={queryClient}>
            <PortalSessionGuard portal="admin">
              <PlatformOverviewScreen />
            </PortalSessionGuard>
          </QueryClientProvider>
        </NuqsTestingAdapter>
      );

      await waitFor(() => {
        expect(assignSpy).toHaveBeenCalledTimes(1);
      });
      expect(assignSpy).toHaveBeenCalledWith(
        expect.stringContaining('/admin/login?reason=expired')
      );
    }
  );
});
