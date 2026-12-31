import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';
import { ANALYTICS_INVALID_DATE_RANGE_MESSAGE } from '@/features/tenant-admin/overview/overview.schema';
import { getTenantTodayIso } from '@/features/tenant-admin/schedule/schedule.schema';

import { TenantAnalyticsScreen } from './analytics-screen';

jest.mock('@/features/auth/portal-session-guard', () => {
  const actual = jest.requireActual('@/features/auth/portal-session-guard');
  return {
    ...actual,
    notifyPortalSessionExpired: jest.fn(),
  };
});

jest.mock('@/features/tenant-admin/schedule/schedule.schema', () => {
  const actual = jest.requireActual('@/features/tenant-admin/schedule/schedule.schema');
  return {
    ...actual,
    getTenantTodayIso: jest.fn(() => '2026-12-21'),
  };
});

const sampleCancellations = {
  fromDate: '2026-12-20',
  toDate: '2026-12-20',
  serviceId: null,
  staffId: null,
  totalTickets: 42,
  completedTickets: 30,
  noShowTickets: 3,
  noShowRate: 7.1,
  totalAppointments: 20,
  cancelledAppointments: 1,
  cancellationRate: 5,
  appointmentTickets: 17,
  walkInTickets: 25,
  appointmentShareRate: 40.5,
  walkInShareRate: 59.5,
  hourlyBreakdown: [
    { hourSlot: 9, totalTickets: 12, completedTickets: 9, noShowTickets: 1, avgWaitMinutes: 6.5 },
  ],
  serviceBreakdown: [
    {
      serviceId: 'svc-1',
      serviceCode: 'SVC-001',
      serviceName: 'Khám tổng quát',
      totalTickets: 42,
      completedTickets: 30,
      noShowTickets: 3,
      noShowRate: 7.1,
      totalAppointments: 20,
      cancelledAppointments: 1,
      cancellationRate: 5,
    },
  ],
};

const servicesPayload = {
  success: true,
  data: {
    items: [
      {
        id: 'svc-1',
        serviceCode: 'SVC-001',
        serviceName: 'Khám tổng quát',
        standardDuration: 20,
        price: 150000,
        status: 'ACTIVE',
      },
    ],
    page: 1,
    size: 100,
    totalElements: 1,
    totalPages: 1,
  },
};

const staffPayload = {
  success: true,
  data: {
    items: [
      {
        id: 'staff-1',
        staffCode: 'STAFF-0001',
        fullName: 'Bác sĩ Lan',
        role: 'SERVICE_POINT',
        status: 'ACTIVE',
      },
    ],
    page: 1,
    size: 100,
    totalElements: 1,
    totalPages: 1,
  },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface FetchScript {
  services?: (url: URL) => Response | Promise<Response>;
  staff?: (url: URL) => Response | Promise<Response>;
  cancellations?: (url: URL) => Response | Promise<Response>;
  performance?: (url: URL) => Response | Promise<Response>;
  feedback?: (url: URL) => Response | Promise<Response>;
  exportResponse?: (url: URL) => Response | Promise<Response>;
}

const samplePerformance = {
  fromDate: '2026-12-20',
  toDate: '2026-12-20',
  serviceId: null,
  staffId: null,
  totalCompletedServed: 30,
  overallAvgServeMinutes: 18,
  hourlyServeTrend: [{ hourSlot: 9, completedCount: 12, avgServeMinutes: 17, avgWaitMinutes: 6.5 }],
  serviceVariances: [
    {
      serviceId: 'svc-1',
      serviceCode: 'SVC-001',
      serviceName: 'Khám tổng quát',
      standardDurationMinutes: 15,
      actualAvgServeMinutes: 18,
      varianceMinutes: 3,
      servedCount: 30,
      overtimeCount: 4,
      overtimeRate: 13.3,
    },
  ],
  staffLeaderboard: [
    {
      staffId: 'staff-1',
      staffCode: 'STAFF-0001',
      staffName: 'Bác sĩ Lan',
      servedCount: 30,
      avgServeMinutes: 18,
      overtimeCount: 4,
      totalFeedbackCount: 9,
      positiveFeedbackCount: 8,
      positiveFeedbackRate: 88.9,
    },
    {
      staffId: 'staff-2',
      staffCode: 'STAFF-0002',
      staffName: 'Lê Minh',
      servedCount: 0,
      avgServeMinutes: 0,
      overtimeCount: 0,
      totalFeedbackCount: 0,
      positiveFeedbackCount: 0,
      positiveFeedbackRate: null,
    },
  ],
  counterOvertimeAlerts: [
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
  ],
};

const sampleFeedbackTrends = {
  fromDate: '2026-12-20',
  toDate: '2026-12-20',
  serviceId: null,
  providerId: null,
  totalFeedbacks: 9,
  averageRating: 4.4,
  csatPercentage: 77.8,
  negativeCount: 1,
  ratingDistribution: { '1': 1, '2': 0, '3': 1, '4': 2, '5': 5 },
  weeklyTrends: [
    {
      periodLabel: '2026-W51',
      periodStart: '2026-12-14',
      totalFeedbacks: 9,
      averageRating: 4.4,
      csatPercentage: 77.8,
    },
  ],
  monthlyTrends: [
    {
      periodLabel: '2026-12',
      periodStart: '2026-12-01',
      totalFeedbacks: 9,
      averageRating: 4.4,
      csatPercentage: 77.8,
    },
  ],
};

function installFetchMock(script: FetchScript = {}) {
  return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const rawUrl = String(input);
    const parsed = new URL(rawUrl, 'http://localhost:3000');

    if (rawUrl.startsWith('/api/tenant/services?')) {
      if (script.services) {
        return script.services(parsed);
      }
      return jsonResponse(servicesPayload);
    }
    if (rawUrl.startsWith('/api/tenant/staff?')) {
      if (script.staff) {
        return script.staff(parsed);
      }
      return jsonResponse(staffPayload);
    }
    if (parsed.pathname === '/api/tenant/analytics/cancellations-noshows') {
      if (script.cancellations) {
        return script.cancellations(parsed);
      }
      return jsonResponse({ success: true, data: sampleCancellations });
    }
    if (parsed.pathname === '/api/tenant/analytics/service-performance') {
      if (script.performance) {
        return script.performance(parsed);
      }
      return jsonResponse({ success: true, data: samplePerformance });
    }
    if (parsed.pathname === '/api/tenant/analytics/feedback-trends') {
      if (script.feedback) {
        return script.feedback(parsed);
      }
      return jsonResponse({ success: true, data: sampleFeedbackTrends });
    }
    if (parsed.pathname === '/api/tenant/analytics/export') {
      if (script.exportResponse) {
        return script.exportResponse(parsed);
      }
      return new Response('ticketCode,status\nA-001,COMPLETED\n', {
        status: 200,
        headers: {
          'content-type': 'text/csv; charset=UTF-8',
          'content-disposition':
            'attachment; filename="nextturn-report-pk-alpha-2026-12-20_to_2026-12-20.csv"',
        },
      });
    }

    throw new Error(`Unexpected fetch call: ${rawUrl}`);
  });
}

function renderScreen(
  options: {
    searchParams?: string;
    tenantTimeZone?: string;
    onUrlUpdate?: (event: { searchParams: URLSearchParams; queryString: string }) => void;
  } = {}
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter
        searchParams={options.searchParams}
        onUrlUpdate={options.onUrlUpdate}
        hasMemory
      >
        <TenantAnalyticsScreen tenantSlug="pk-alpha" tenantTimeZone={options.tenantTimeZone} />
      </NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

describe('TenantAnalyticsScreen', () => {
  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      value: jest.fn(() => 'blob:nextturn-report'),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: jest.fn(),
      configurable: true,
      writable: true,
    });
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.mocked(notifyPortalSessionExpired).mockClear();
  });

  it('renders the shared toolbar, dual-match Nhân sự filter copy, export buttons, and cancellations tab charts/table', async () => {
    const fetchSpy = installFetchMock();

    renderScreen();

    expect(screen.getByRole('tab', { name: 'Hủy lịch và vắng mặt' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('tab', { name: 'Hiệu suất dịch vụ và nhân sự' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Xu hướng hài lòng' })).toBeInTheDocument();

    expect(screen.getByLabelText('Khoảng thời gian')).toHaveValue('TODAY');
    expect(screen.getByLabelText('Dịch vụ')).toBeInTheDocument();
    expect(screen.getByLabelText('Nhân sự')).toBeInTheDocument();
    expect(
      screen.getByText('Lọc theo Điểm phục vụ hoặc Nhân viên quầy (nền tảng khớp cả hai).')
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Điểm phục vụ')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Từ ngày')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Đến ngày')).not.toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Xuất CSV' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeEnabled();

    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-segment="completed"]').length).toBeGreaterThan(0);
    expect(screen.getByTestId('avg-wait-chart')).toBeInTheDocument();
    expect(screen.getAllByTestId('avg-wait-point')).toHaveLength(24);
    expect(screen.getByTestId('appointment-share-bar')).toBeInTheDocument();
    expect(screen.getByText(/40,5%/)).toBeInTheDocument();
    expect(screen.getByText(/59,5%/)).toBeInTheDocument();
    expect(screen.getByText('SVC-001')).toBeInTheDocument();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getAllByText('7,1%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('5%').length).toBeGreaterThan(0);

    const cancellationCall = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .find((url) => url.pathname === '/api/tenant/analytics/cancellations-noshows');
    expect(cancellationCall?.search).toBe('?preset=TODAY');
  });

  it('blocks cancellations queries and export triggers until an incomplete or inverted CUSTOM range is fixed', async () => {
    const fetchSpy = installFetchMock();

    renderScreen({ searchParams: 'preset=CUSTOM&fromDate=2026-12-01' });

    expect(screen.getByLabelText('Từ ngày')).toHaveValue('2026-12-01');
    expect(screen.getByLabelText('Đến ngày')).toHaveValue('');
    expect(screen.getByTestId('custom-date-error')).toHaveTextContent(
      ANALYTICS_INVALID_DATE_RANGE_MESSAGE
    );
    expect(screen.getByRole('button', { name: 'Xuất CSV' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeDisabled();

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([input]) =>
          String(input).includes('/api/tenant/analytics/cancellations-noshows')
        )
      ).toBe(false);
    });

    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-12-31' } });

    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();
    expect(screen.queryByTestId('custom-date-error')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất CSV' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeEnabled();

    const cancellationUrl = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .find((url) => url.pathname === '/api/tenant/analytics/cancellations-noshows');
    expect(cancellationUrl?.searchParams.get('preset')).toBe('CUSTOM');
    expect(cancellationUrl?.searchParams.get('fromDate')).toBe('2026-12-01');
    expect(cancellationUrl?.searchParams.get('toDate')).toBe('2026-12-31');
  });

  it('shows an inline error for an inverted CUSTOM range', () => {
    const fetchSpy = installFetchMock();

    renderScreen({ searchParams: 'preset=CUSTOM&fromDate=2026-12-08&toDate=2026-12-07' });

    expect(screen.getByTestId('custom-date-error')).toHaveTextContent(
      ANALYTICS_INVALID_DATE_RANGE_MESSAGE
    );
    expect(screen.getByRole('button', { name: 'Xuất CSV' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeDisabled();
    expect(
      fetchSpy.mock.calls.some(([input]) =>
        String(input).includes('/api/tenant/analytics/cancellations-noshows')
      )
    ).toBe(false);
  });

  it('sanitizes invalid URL enums and dates silently and replaces the URL', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock();

    renderScreen({
      searchParams:
        'tab=bogus&preset=YESTERDAY&fromDate=2026-12-01&toDate=2026-12-07&serviceId=%20svc-1%20',
      onUrlUpdate,
    });

    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Hủy lịch và vắng mặt' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByLabelText('Khoảng thời gian')).toHaveValue('TODAY');

    const cancellationUrl = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .find((url) => url.pathname === '/api/tenant/analytics/cancellations-noshows');
    expect(cancellationUrl?.search).toBe('?preset=TODAY&serviceId=svc-1');

    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    const finalSearchParams = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
    expect(finalSearchParams.get('tab')).toBeNull();
    expect(finalSearchParams.get('preset')).toBeNull();
    expect(finalSearchParams.get('fromDate')).toBeNull();
    expect(finalSearchParams.get('toDate')).toBeNull();
    expect(finalSearchParams.get('serviceId')).toBe('svc-1');
  });

  it('preserves shared filters across tab switches and switches the staff filter label between Nhân sự and Điểm phục vụ', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock();

    renderScreen({
      searchParams: 'tab=performance&preset=LAST_7_DAYS&serviceId=svc-1&staffId=staff-1',
      onUrlUpdate,
    });

    expect(screen.getByRole('tab', { name: 'Hiệu suất dịch vụ và nhân sự' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(await screen.findByTestId('hourly-serve-chart')).toBeInTheDocument();
    expect(screen.getByTestId('performance-tab-mount')).toBeInTheDocument();
    expect(screen.getByLabelText('Nhân sự')).toHaveValue('staff-1');
    expect(
      screen.getByText('Lọc theo Điểm phục vụ hoặc Nhân viên quầy (nền tảng khớp cả hai).')
    ).toBeInTheDocument();
    const performanceUrl = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .find((url) => url.pathname === '/api/tenant/analytics/service-performance');
    expect(performanceUrl?.searchParams.get('preset')).toBe('LAST_7_DAYS');
    expect(performanceUrl?.searchParams.get('serviceId')).toBe('svc-1');
    expect(performanceUrl?.searchParams.get('staffId')).toBe('staff-1');

    await user.click(screen.getByRole('tab', { name: 'Xu hướng hài lòng' }));

    expect(screen.getByRole('tab', { name: 'Xu hướng hài lòng' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(await screen.findByTestId('weekly-csat-chart')).toBeInTheDocument();
    expect(screen.getByTestId('feedback-tab-mount')).toBeInTheDocument();
    expect(screen.getByLabelText('Điểm phục vụ')).toHaveValue('staff-1');
    expect(screen.queryByLabelText('Nhân sự')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Lọc theo Điểm phục vụ hoặc Nhân viên quầy (nền tảng khớp cả hai).')
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('svc-1');
    expect(screen.getByLabelText('Khoảng thời gian')).toHaveValue('LAST_7_DAYS');
    const feedbackTrendsUrl = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .find((url) => url.pathname === '/api/tenant/analytics/feedback-trends');
    expect(feedbackTrendsUrl?.searchParams.get('preset')).toBe('LAST_7_DAYS');
    expect(feedbackTrendsUrl?.searchParams.get('serviceId')).toBe('svc-1');
    expect(feedbackTrendsUrl?.searchParams.get('staffId')).toBe('staff-1');

    const feedbackUrl = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
    expect(feedbackUrl.get('tab')).toBe('feedback');
    expect(feedbackUrl.get('preset')).toBe('LAST_7_DAYS');
    expect(feedbackUrl.get('serviceId')).toBe('svc-1');
    expect(feedbackUrl.get('staffId')).toBe('staff-1');

    await user.click(screen.getByRole('tab', { name: 'Hủy lịch và vắng mặt' }));

    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();
    expect(screen.getByLabelText('Nhân sự')).toHaveValue('staff-1');
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('svc-1');
    expect(screen.getByLabelText('Khoảng thời gian')).toHaveValue('LAST_7_DAYS');
    const cancellationsUrl = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .find((url) => url.pathname === '/api/tenant/analytics/cancellations-noshows');
    expect(cancellationsUrl?.searchParams.get('preset')).toBe('LAST_7_DAYS');
    expect(cancellationsUrl?.searchParams.get('serviceId')).toBe('svc-1');
    expect(cancellationsUrl?.searchParams.get('staffId')).toBe('staff-1');
    const finalUrl = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
    expect(finalUrl.get('tab')).toBeNull();
    expect(finalUrl.get('serviceId')).toBe('svc-1');
  });

  it('clears fromDate and toDate when switching away from CUSTOM', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    installFetchMock();

    renderScreen({
      searchParams: 'preset=CUSTOM&fromDate=2026-12-01&toDate=2026-12-31',
      onUrlUpdate,
    });
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Khoảng thời gian'), 'THIS_MONTH');

    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('preset')).toBe('THIS_MONTH');
      expect(params.get('fromDate')).toBeNull();
      expect(params.get('toDate')).toBeNull();
    });
    expect(screen.queryByLabelText('Từ ngày')).not.toBeInTheDocument();
  });

  it('downloads CSV through the BFF without writing format into the page URL', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    const fetchSpy = installFetchMock();

    renderScreen({ onUrlUpdate });
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

    await waitFor(() => {
      const exportUrl = fetchSpy.mock.calls
        .map(([input]) => new URL(String(input), 'http://localhost:3000'))
        .find((url) => url.pathname === '/api/tenant/analytics/export');
      expect(exportUrl?.searchParams.get('format')).toBe('CSV');
      expect(exportUrl?.searchParams.get('preset')).toBe('TODAY');
    });
    expect(URL.createObjectURL).toHaveBeenCalled();
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    expect(onUrlUpdate.mock.calls.every(([event]) => !event.searchParams.has('format'))).toBe(true);
  });

  it('offers Thử xuất CSV on DASH_003 and retries with CSV', async () => {
    const user = userEvent.setup();
    let exportCallCount = 0;
    const fetchSpy = installFetchMock({
      exportResponse: () => {
        exportCallCount += 1;
        if (exportCallCount === 1) {
          return jsonResponse(
            {
              success: false,
              errorCode: 'DASH_003',
              message: 'Không thể tạo báo cáo định dạng Excel. Vui lòng thử xuất CSV.',
            },
            500
          );
        }
        return new Response('ticketCode\nA-001\n', {
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=UTF-8',
            'content-disposition': 'attachment; filename="report.csv"',
          },
        });
      },
    });

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    const alert = await screen.findByTestId('export-xlsx-alert');
    expect(alert).toHaveTextContent(
      'Không thể tạo báo cáo định dạng Excel. Vui lòng thử xuất CSV.'
    );
    expect(alert).not.toHaveTextContent('DASH_003');

    await user.click(screen.getByRole('button', { name: 'Thử xuất CSV' }));

    await waitFor(() => {
      expect(screen.queryByTestId('export-xlsx-alert')).not.toBeInTheDocument();
    });
    const exportUrls = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .filter((url) => url.pathname === '/api/tenant/analytics/export');
    expect(exportUrls.map((url) => url.searchParams.get('format'))).toEqual(['XLSX', 'CSV']);
  });

  it('renders an inline date-range error when export returns DASH_001 without exposing the raw code', async () => {
    const user = userEvent.setup();
    installFetchMock({
      exportResponse: () =>
        jsonResponse(
          {
            success: false,
            errorCode: 'DASH_001',
            message: 'fromDate must be before toDate',
          },
          400
        ),
    });

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

    const error = await screen.findByTestId('export-date-error');
    expect(error).toHaveTextContent(ANALYTICS_INVALID_DATE_RANGE_MESSAGE);
    expect(error).not.toHaveTextContent('DASH_001');
  });

  it('shows manual retry for 5XX export responses and succeeds on retry', async () => {
    const user = userEvent.setup();
    let exportCallCount = 0;
    const fetchSpy = installFetchMock({
      exportResponse: () => {
        exportCallCount += 1;
        if (exportCallCount === 1) {
          return jsonResponse(
            { success: false, errorCode: 'SYS_001', message: 'Internal server error' },
            502
          );
        }
        return new Response('ticketCode\nA-001\n', {
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=UTF-8',
            'content-disposition': 'attachment; filename="report.csv"',
          },
        });
      },
    });

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

    const alert = await screen.findByTestId('export-retry-alert');
    expect(alert).toHaveTextContent('Không thể xuất báo cáo. Vui lòng thử lại.');
    expect(alert).not.toHaveTextContent('SYS_001');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    await waitFor(() => {
      expect(screen.queryByTestId('export-retry-alert')).not.toBeInTheDocument();
    });
    const exportUrls = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .filter((url) => url.pathname === '/api/tenant/analytics/export');
    expect(exportUrls).toHaveLength(2);
    expect(exportUrls.every((url) => url.searchParams.get('format') === 'CSV')).toBe(true);
  });

  it('shows manual retry on network failure during export', async () => {
    const user = userEvent.setup();
    let exportCallCount = 0;
    installFetchMock({
      exportResponse: () => {
        exportCallCount += 1;
        if (exportCallCount === 1) {
          throw new TypeError('Failed to fetch');
        }
        return new Response('ticketCode\nA-001\n', {
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=UTF-8',
            'content-disposition': 'attachment; filename="report.csv"',
          },
        });
      },
    });

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

    expect(await screen.findByTestId('export-retry-alert')).toHaveTextContent(
      'Không thể xuất báo cáo. Vui lòng thử lại.'
    );
  });

  it('renders cancellations query errors in plain Vietnamese without raw backend codes', async () => {
    installFetchMock({
      cancellations: () =>
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_005',
            message: 'Không thể tải dữ liệu hủy lịch và vắng mặt. Vui lòng thử lại.',
          },
          500
        ),
    });

    renderScreen();

    const alert = await screen.findByTestId('cancellations-error');
    expect(alert).toHaveTextContent(
      'Không thể tải dữ liệu hủy lịch và vắng mặt. Vui lòng thử lại.'
    );
    expect(alert).not.toHaveTextContent('SYS_005');
  });

  it('updates CUSTOM dates, service, and staff filters and clears optional values', async () => {
    const user = userEvent.setup();
    installFetchMock();

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();
    await screen.findByRole('option', { name: /SVC-001/ });
    await screen.findByRole('option', { name: /STAFF-0001/ });

    await user.selectOptions(screen.getByLabelText('Khoảng thời gian'), 'CUSTOM');
    const fromDateInput = screen.getByLabelText('Từ ngày');
    const toDateInput = screen.getByLabelText('Đến ngày');
    const customDateError = screen.getByTestId('custom-date-error');
    expect(fromDateInput).toHaveValue('');
    expect(customDateError).toBeInTheDocument();
    expect(fromDateInput).toHaveAttribute('aria-invalid', 'true');
    expect(toDateInput).toHaveAttribute('aria-invalid', 'true');
    expect(fromDateInput).toHaveAttribute('aria-describedby', customDateError.id);
    expect(toDateInput).toHaveAttribute('aria-describedby', customDateError.id);

    fireEvent.change(fromDateInput, { target: { value: '2026-12-01' } });
    fireEvent.change(toDateInput, { target: { value: '2026-12-31' } });
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();
    expect(fromDateInput).not.toHaveAttribute('aria-invalid', 'true');
    expect(fromDateInput).not.toHaveAttribute('aria-describedby');

    await user.selectOptions(screen.getByLabelText('Dịch vụ'), 'svc-1');
    await user.selectOptions(screen.getByLabelText('Nhân sự'), 'staff-1');
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('svc-1');
    expect(screen.getByLabelText('Nhân sự')).toHaveValue('staff-1');

    await user.selectOptions(screen.getByLabelText('Dịch vụ'), '');
    await user.selectOptions(screen.getByLabelText('Nhân sự'), '');
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('');
    expect(screen.getByLabelText('Nhân sự')).toHaveValue('');

    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '' } });
    expect(screen.getByTestId('custom-date-error')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Khoảng thời gian'), 'TODAY');
    expect(screen.queryByLabelText('Từ ngày')).not.toBeInTheDocument();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();
  });

  it('maps a non-JSON export error body to a retry error', async () => {
    const user = userEvent.setup();
    installFetchMock({
      exportResponse: () =>
        new Response('<html>bad gateway</html>', {
          status: 502,
          headers: { 'content-type': 'text/html' },
        }),
    });

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

    expect(await screen.findByTestId('export-retry-alert')).toHaveTextContent(
      'Không thể xuất báo cáo. Vui lòng thử lại.'
    );
  });

  it('reads a Response.blob body and skips DOM download when createObjectURL is unavailable', async () => {
    const user = userEvent.setup();
    const fetchSpy = installFetchMock({
      exportResponse: () => {
        const response = new Response('csv', {
          status: 200,
          headers: {
            'content-type': 'text/csv; charset=UTF-8',
            'content-disposition': 'attachment; filename="report.csv"',
          },
        });
        Object.defineProperty(response, 'blob', {
          value: async () => new Blob(['csv'], { type: 'text/csv' }),
        });
        return response;
      },
    });
    Object.defineProperty(URL, 'createObjectURL', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([input]) =>
          String(input).startsWith('/api/tenant/analytics/export?')
        )
      ).toBe(true);
    });
    expect(screen.queryByTestId('export-retry-alert')).not.toBeInTheDocument();
  });

  it('downloads successfully when revokeObjectURL is unavailable', async () => {
    const user = userEvent.setup();
    const createObjectURL = jest.fn(() => 'blob:nextturn-report');
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    installFetchMock();

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xuất Excel' }));

    await waitFor(() => expect(createObjectURL).toHaveBeenCalled());
    expect(screen.queryByTestId('export-retry-alert')).not.toBeInTheDocument();
  });

  it('surfaces the plain fallback message when the cancellations request rejects', async () => {
    installFetchMock({
      cancellations: () => {
        throw new TypeError('Failed to fetch');
      },
    });

    renderScreen();

    expect(await screen.findByTestId('cancellations-error')).toHaveTextContent(
      'Không thể tải dữ liệu hủy lịch và vắng mặt. Vui lòng thử lại.'
    );
  });

  it('renders service performance BFF errors in plain Vietnamese without raw codes', async () => {
    installFetchMock({
      performance: () =>
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_005',
            message: 'Không thể tải dữ liệu hiệu suất dịch vụ và nhân sự. Vui lòng thử lại.',
          },
          500
        ),
    });

    renderScreen({ searchParams: 'tab=performance' });

    const alert = await screen.findByTestId('performance-error');
    expect(alert).toHaveTextContent(
      'Không thể tải dữ liệu hiệu suất dịch vụ và nhân sự. Vui lòng thử lại.'
    );
    expect(alert).not.toHaveTextContent('SYS_005');
  });

  it('surfaces the plain fallback when the performance request rejects', async () => {
    installFetchMock({
      performance: () => {
        throw new TypeError('Failed to fetch');
      },
    });

    renderScreen({ searchParams: 'tab=performance' });

    expect(await screen.findByTestId('performance-error')).toHaveTextContent(
      'Không thể tải dữ liệu hiệu suất dịch vụ và nhân sự. Vui lòng thử lại.'
    );
  });

  it('renders feedback trends BFF errors in plain Vietnamese without raw codes', async () => {
    installFetchMock({
      feedback: () =>
        jsonResponse(
          {
            success: false,
            errorCode: 'SYS_005',
            message: 'Không thể tải dữ liệu xu hướng hài lòng. Vui lòng thử lại.',
          },
          500
        ),
    });

    renderScreen({ searchParams: 'tab=feedback' });

    const alert = await screen.findByTestId('feedback-error');
    expect(alert).toHaveTextContent('Không thể tải dữ liệu xu hướng hài lòng. Vui lòng thử lại.');
    expect(alert).not.toHaveTextContent('SYS_005');
  });

  it('surfaces the plain fallback when the feedback trends request rejects', async () => {
    installFetchMock({
      feedback: () => {
        throw new TypeError('Failed to fetch');
      },
    });

    renderScreen({ searchParams: 'tab=feedback' });

    expect(await screen.findByTestId('feedback-error')).toHaveTextContent(
      'Không thể tải dữ liệu xu hướng hài lòng. Vui lòng thử lại.'
    );
  });

  it('loads every filter option page, labels inactive records, and scopes the tab 3 staff filter to SERVICE_POINT', async () => {
    const user = userEvent.setup();
    const fetchSpy = installFetchMock({
      services: (url) => {
        if (url.searchParams.get('page') === '1') {
          return jsonResponse({
            success: true,
            data: {
              items: [
                {
                  id: 'svc-1',
                  serviceCode: 'SVC-001',
                  serviceName: 'Khám tổng quát',
                  standardDuration: 20,
                  price: 150000,
                  status: 'ACTIVE',
                },
              ],
              page: 1,
              size: 100,
              totalElements: 2,
              totalPages: 2,
            },
          });
        }
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: 'svc-2',
                serviceCode: 'SVC-002',
                serviceName: 'Khám cũ',
                standardDuration: 20,
                price: 100000,
                status: 'INACTIVE',
              },
            ],
            page: 2,
            size: 100,
            totalElements: 2,
            totalPages: 2,
          },
        });
      },
      staff: (url) => {
        if (url.searchParams.get('page') === '1') {
          return jsonResponse({
            success: true,
            data: {
              items: [
                {
                  id: 'staff-1',
                  staffCode: 'STAFF-0001',
                  fullName: 'Bác sĩ Lan',
                  role: 'SERVICE_POINT',
                  status: 'ACTIVE',
                },
                {
                  id: 'staff-2',
                  staffCode: 'STAFF-0002',
                  fullName: 'Lễ tân An',
                  role: 'COUNTER',
                  status: 'ACTIVE',
                },
              ],
              page: 1,
              size: 100,
              totalElements: 3,
              totalPages: 2,
            },
          });
        }
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: 'staff-3',
                staffCode: 'STAFF-0003',
                fullName: 'Bác sĩ Minh',
                role: 'SERVICE_POINT',
                status: 'INACTIVE',
              },
            ],
            page: 2,
            size: 100,
            totalElements: 3,
            totalPages: 2,
          },
        });
      },
    });

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    expect(
      await screen.findByRole('option', { name: 'SVC-002 — Khám cũ (Ngừng hoạt động)' })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('option', {
        name: 'STAFF-0003 — Bác sĩ Minh (Ngừng hoạt động)',
      })
    ).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'STAFF-0002 — Lễ tân An' })).toBeInTheDocument();

    const optionCalls = fetchSpy.mock.calls.map(
      ([input]) => new URL(String(input), 'http://localhost:3000')
    );
    const serviceCalls = optionCalls.filter((url) => url.pathname === '/api/tenant/services');
    const staffCalls = optionCalls.filter((url) => url.pathname === '/api/tenant/staff');
    expect(serviceCalls.map((url) => url.searchParams.get('page'))).toEqual(['1', '2']);
    expect(serviceCalls.every((url) => url.searchParams.get('status') === null)).toBe(true);
    expect(staffCalls.map((url) => url.searchParams.get('page'))).toEqual(['1', '2']);
    expect(staffCalls.every((url) => url.searchParams.get('status') === null)).toBe(true);

    await user.click(screen.getByRole('tab', { name: 'Xu hướng hài lòng' }));
    expect(await screen.findByTestId('weekly-csat-chart')).toBeInTheDocument();

    const staffSelect = screen.getByLabelText('Điểm phục vụ');
    expect(
      within(staffSelect).getByRole('option', { name: 'STAFF-0001 — Bác sĩ Lan' })
    ).toBeInTheDocument();
    expect(
      within(staffSelect).getByRole('option', {
        name: 'STAFF-0003 — Bác sĩ Minh (Ngừng hoạt động)',
      })
    ).toBeInTheDocument();
    expect(
      within(staffSelect).queryByRole('option', { name: /STAFF-0002/ })
    ).not.toBeInTheDocument();
  });

  it('uses the tenant timezone date for the fallback export filename', async () => {
    const user = userEvent.setup();
    const downloadedFilenames: string[] = [];
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      downloadedFilenames.push(this.download);
    });
    installFetchMock({
      exportResponse: () =>
        new Response('ticketCode\nA-001\n', {
          status: 200,
          headers: { 'content-type': 'text/csv; charset=UTF-8' },
        }),
    });

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

    await waitFor(() =>
      expect(downloadedFilenames).toContain('nextturn-report-pk-alpha-2026-12-21_to_2026-12-21.csv')
    );
  });

  it.each([
    { tenantTimeZone: 'UTC', expectedDate: '2026-12-20' },
    { tenantTimeZone: 'Asia/Ho_Chi_Minh', expectedDate: '2026-12-21' },
  ])(
    'computes fallback export filename date $expectedDate at 2026-12-20T18:00:00Z for $tenantTimeZone Tenant',
    async ({ tenantTimeZone, expectedDate }) => {
      const actualScheduleSchema = jest.requireActual<
        typeof import('@/features/tenant-admin/schedule/schedule.schema')
      >('@/features/tenant-admin/schedule/schedule.schema');
      const mockedGetTenantTodayIso = jest.mocked(getTenantTodayIso);
      mockedGetTenantTodayIso.mockImplementationOnce((timeZone?: string) =>
        actualScheduleSchema.getTenantTodayIso(timeZone, new Date('2026-12-20T18:00:00Z'))
      );

      const user = userEvent.setup();
      const downloadedFilenames: string[] = [];
      jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement
      ) {
        downloadedFilenames.push(this.download);
      });
      installFetchMock({
        exportResponse: () =>
          new Response('ticketCode\nA-001\n', {
            status: 200,
            headers: { 'content-type': 'text/csv; charset=UTF-8' },
          }),
      });

      renderScreen({ tenantTimeZone });
      expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

      await waitFor(() =>
        expect(downloadedFilenames).toContain(
          `nextturn-report-pk-alpha-${expectedDate}_to_${expectedDate}.csv`
        )
      );
      expect(mockedGetTenantTodayIso).toHaveBeenCalledWith(tenantTimeZone);
    }
  );

  it('blocks performance and feedback queries until an incomplete CUSTOM range is fixed', async () => {
    const fetchSpy = installFetchMock();

    renderScreen({ searchParams: 'tab=performance&preset=CUSTOM&fromDate=2026-12-01' });

    expect(screen.getByTestId('custom-date-error')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([input]) =>
          String(input).includes('/api/tenant/analytics/service-performance')
        )
      ).toBe(false);
    });

    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-12-31' } });

    expect(await screen.findByTestId('hourly-serve-chart')).toBeInTheDocument();
  });

  it('uses manual tab activation on arrow navigation, links active tabpanel, and omits dangling aria-controls on inactive tabs', async () => {
    const user = userEvent.setup();
    const fetchSpy = installFetchMock();

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    const cancellationsTab = screen.getByRole('tab', { name: 'Hủy lịch và vắng mặt' });
    const performanceTab = screen.getByRole('tab', { name: 'Hiệu suất dịch vụ và nhân sự' });
    const feedbackTab = screen.getByRole('tab', { name: 'Xu hướng hài lòng' });

    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', cancellationsTab.id);
    expect(cancellationsTab).toHaveAttribute('aria-controls', panel.id);
    expect(performanceTab).not.toHaveAttribute('aria-controls');
    expect(feedbackTab).not.toHaveAttribute('aria-controls');

    // ArrowRight moves focus without triggering a redundant performance fetch
    cancellationsTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(performanceTab).toHaveFocus();
    expect(cancellationsTab).toHaveAttribute('aria-selected', 'true');
    expect(
      fetchSpy.mock.calls.some(([input]) =>
        String(input).includes('/api/tenant/analytics/service-performance')
      )
    ).toBe(false);

    // Pressing Enter activates the focused tab
    await user.keyboard('{Enter}');
    expect(await screen.findByTestId('hourly-serve-chart')).toBeInTheDocument();
    const performancePanel = screen.getByRole('tabpanel');
    expect(performancePanel).toHaveAttribute('aria-labelledby', performanceTab.id);
    expect(performanceTab).toHaveAttribute('aria-controls', performancePanel.id);
    expect(cancellationsTab).not.toHaveAttribute('aria-controls');
  });

  it('clears a non-Service Point staffId when switching to feedback while keeping other filters and omits it from feedback and export queries', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    const mixedStaffPayload = {
      success: true,
      data: {
        items: [
          {
            id: 'staff-1',
            staffCode: 'STAFF-0001',
            fullName: 'Bác sĩ Lan',
            role: 'SERVICE_POINT',
            status: 'ACTIVE',
          },
          {
            id: 'staff-counter',
            staffCode: 'STAFF-0002',
            fullName: 'Lễ tân An',
            role: 'COUNTER',
            status: 'ACTIVE',
          },
          {
            id: 'staff-admin',
            staffCode: 'STAFF-0003',
            fullName: 'Quản trị Bình',
            role: 'ADMIN',
            status: 'ACTIVE',
          },
        ],
        page: 1,
        size: 100,
        totalElements: 3,
        totalPages: 1,
      },
    };
    const fetchSpy = installFetchMock({
      staff: () => jsonResponse(mixedStaffPayload),
    });

    renderScreen({
      searchParams: 'tab=performance&preset=LAST_7_DAYS&serviceId=svc-1&staffId=staff-counter',
      onUrlUpdate,
    });

    expect(await screen.findByTestId('hourly-serve-chart')).toBeInTheDocument();
    await screen.findByRole('option', { name: 'STAFF-0002 — Lễ tân An' });
    expect(screen.getByLabelText('Nhân sự')).toHaveValue('staff-counter');

    await user.click(screen.getByRole('tab', { name: 'Xu hướng hài lòng' }));

    expect(await screen.findByTestId('weekly-csat-chart')).toBeInTheDocument();
    const staffSelect = screen.getByLabelText('Điểm phục vụ');
    expect(staffSelect).toHaveValue('');
    expect(
      within(staffSelect).queryByRole('option', { name: 'staff-counter' })
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Dịch vụ')).toHaveValue('svc-1');
    expect(screen.getByLabelText('Khoảng thời gian')).toHaveValue('LAST_7_DAYS');

    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('tab')).toBe('feedback');
      expect(params.get('preset')).toBe('LAST_7_DAYS');
      expect(params.get('serviceId')).toBe('svc-1');
      expect(params.get('staffId')).toBeNull();
    });

    const feedbackUrls = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .filter((url) => url.pathname === '/api/tenant/analytics/feedback-trends');
    expect(feedbackUrls).toHaveLength(1);
    expect(feedbackUrls[0]?.searchParams.get('preset')).toBe('LAST_7_DAYS');
    expect(feedbackUrls[0]?.searchParams.get('serviceId')).toBe('svc-1');
    expect(feedbackUrls[0]?.searchParams.get('staffId')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

    await waitFor(() => {
      const exportUrl = fetchSpy.mock.calls
        .map(([input]) => new URL(String(input), 'http://localhost:3000'))
        .find((url) => url.pathname === '/api/tenant/analytics/export');
      expect(exportUrl?.searchParams.get('format')).toBe('CSV');
      expect(exportUrl?.searchParams.get('serviceId')).toBe('svc-1');
      expect(exportUrl?.searchParams.get('staffId')).toBeNull();
    });
  });

  it('gates feedback-trends and clears a non-Service Point staffId on direct URL navigation after staff loads', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    const staffDeferredControls: { resolve?: (response: Response) => void } = {};
    const staffDeferred = new Promise<Response>((resolve) => {
      staffDeferredControls.resolve = resolve;
    });
    const fetchSpy = installFetchMock({
      staff: () => staffDeferred,
    });

    renderScreen({
      searchParams: 'tab=feedback&preset=LAST_7_DAYS&serviceId=svc-1&staffId=staff-admin',
      onUrlUpdate,
    });

    // While staffQuery is pending, feedback-trends must not be called with the unvalidated staffId
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(([input]) => String(input).startsWith('/api/tenant/staff?'))
      ).toBe(true);
    });
    expect(
      fetchSpy.mock.calls.some(([input]) =>
        String(input).includes('/api/tenant/analytics/feedback-trends')
      )
    ).toBe(false);

    staffDeferredControls.resolve?.(
      jsonResponse({
        success: true,
        data: {
          items: [
            {
              id: 'staff-1',
              staffCode: 'STAFF-0001',
              fullName: 'Bác sĩ Lan',
              role: 'SERVICE_POINT',
              status: 'ACTIVE',
            },
            {
              id: 'staff-admin',
              staffCode: 'STAFF-0003',
              fullName: 'Quản trị Bình',
              role: 'ADMIN',
              status: 'ACTIVE',
            },
          ],
          page: 1,
          size: 100,
          totalElements: 2,
          totalPages: 1,
        },
      })
    );

    expect(await screen.findByTestId('weekly-csat-chart')).toBeInTheDocument();
    const staffSelect = screen.getByLabelText('Điểm phục vụ');
    expect(staffSelect).toHaveValue('');
    expect(
      within(staffSelect).queryByRole('option', { name: 'staff-admin' })
    ).not.toBeInTheDocument();

    await waitFor(() => {
      const params = onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;
      expect(params.get('tab')).toBe('feedback');
      expect(params.get('preset')).toBe('LAST_7_DAYS');
      expect(params.get('serviceId')).toBe('svc-1');
      expect(params.get('staffId')).toBeNull();
    });

    const feedbackUrls = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .filter((url) => url.pathname === '/api/tenant/analytics/feedback-trends');
    expect(feedbackUrls).toHaveLength(1);
    expect(feedbackUrls[0]?.searchParams.get('staffId')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Xuất CSV' }));

    await waitFor(() => {
      const exportUrl = fetchSpy.mock.calls
        .map(([input]) => new URL(String(input), 'http://localhost:3000'))
        .find((url) => url.pathname === '/api/tenant/analytics/export');
      expect(exportUrl?.searchParams.get('staffId')).toBeNull();
    });
  });

  it('does not hang feedback-trends on direct URL navigation when staff options fail to load', async () => {
    const fetchSpy = installFetchMock({
      staff: () => jsonResponse({ success: false, message: 'Server error' }, 500),
    });

    renderScreen({
      searchParams: 'tab=feedback&staffId=staff-1',
    });

    expect(await screen.findByTestId('weekly-csat-chart')).toBeInTheDocument();
    const feedbackUrls = fetchSpy.mock.calls
      .map(([input]) => new URL(String(input), 'http://localhost:3000'))
      .filter((url) => url.pathname === '/api/tenant/analytics/feedback-trends');
    expect(feedbackUrls).toHaveLength(1);
    expect(feedbackUrls[0]?.searchParams.get('staffId')).toBe('staff-1');
  });

  it('renders inline retry buttons in all analytics tabs and recovers on refetch', async () => {
    const user = userEvent.setup();
    let cancellationsAttempts = 0;
    let performanceAttempts = 0;
    let feedbackAttempts = 0;

    installFetchMock({
      cancellations: () => {
        cancellationsAttempts += 1;
        if (cancellationsAttempts === 1) {
          return jsonResponse({ success: false, message: 'Lỗi tải hủy lịch.' }, 500);
        }
        return jsonResponse({ success: true, data: sampleCancellations });
      },
      performance: () => {
        performanceAttempts += 1;
        if (performanceAttempts === 1) {
          return jsonResponse({ success: false, message: 'Lỗi tải hiệu suất.' }, 500);
        }
        return jsonResponse({ success: true, data: samplePerformance });
      },
      feedback: () => {
        feedbackAttempts += 1;
        if (feedbackAttempts === 1) {
          return jsonResponse({ success: false, message: 'Lỗi tải xu hướng hài lòng.' }, 500);
        }
        return jsonResponse({ success: true, data: sampleFeedbackTrends });
      },
    });

    renderScreen();

    const cancellationsError = await screen.findByTestId('cancellations-error');
    expect(cancellationsError).toHaveTextContent('Lỗi tải hủy lịch.');
    await user.click(within(cancellationsError).getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();
    expect(cancellationsAttempts).toBe(2);

    await user.click(screen.getByRole('tab', { name: 'Hiệu suất dịch vụ và nhân sự' }));
    const performanceError = await screen.findByTestId('performance-error');
    expect(performanceError).toHaveTextContent('Lỗi tải hiệu suất.');
    await user.click(within(performanceError).getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(screen.queryByTestId('performance-error')).not.toBeInTheDocument();
    });
    expect(performanceAttempts).toBe(2);

    await user.click(screen.getByRole('tab', { name: 'Xu hướng hài lòng' }));
    const feedbackError = await screen.findByTestId('feedback-error');
    expect(feedbackError).toHaveTextContent('Lỗi tải xu hướng hài lòng.');
    await user.click(within(feedbackError).getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByTestId('weekly-csat-chart')).toBeInTheDocument();
    expect(feedbackAttempts).toBe(2);
  });

  it('notifies PortalSessionGuard on HTTP 401 with empty body during export and resets loading state without showing an error alert', async () => {
    const user = userEvent.setup();
    const notifySpy = jest.mocked(notifyPortalSessionExpired);

    installFetchMock({
      exportResponse: () => new Response(null, { status: 401 }),
    });

    renderScreen();
    expect(await screen.findByTestId('hourly-stacked-bar')).toBeInTheDocument();

    const exportCsvButton = screen.getByRole('button', { name: 'Xuất CSV' });
    await user.click(exportCsvButton);

    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledTimes(1);
    });

    expect(screen.queryByTestId('export-retry-alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('export-xlsx-alert')).not.toBeInTheDocument();
    expect(screen.queryByTestId('export-date-error')).not.toBeInTheDocument();
    expect(exportCsvButton).toBeEnabled();
  });
});
