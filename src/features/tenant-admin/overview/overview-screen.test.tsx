import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

import { getTenantTodayIso } from '@/features/tenant-admin/schedule/schedule.schema';
import { formatBackendTimestamp } from '@/lib/bff/timestamp';
import {
  createMockEventSourceHarness,
  type MockEventSource,
  type MockEventSourceHarness,
} from '@/lib/testing/mock-event-source';

import { TenantAdminOverviewScreen } from './overview-screen';
import { TENANT_DASHBOARD_BOOTSTRAP_PATH } from './overview-stream';
import {
  DASHBOARD_SSE_EVENT_TYPES,
  type CounterOvertimeAlert,
  type TenantDashboardOverview,
} from './overview.schema';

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

function installEventSourceHarness(): {
  harness: MockEventSourceHarness;
  restore: () => void;
} {
  const harness = createMockEventSourceHarness();
  const originalEventSource = globalThis.EventSource;

  class StubEventSource {
    constructor(url: string, init?: { withCredentials?: boolean }) {
      return harness.factory(url, Boolean(init?.withCredentials)) as unknown as StubEventSource;
    }
  }

  Object.defineProperty(globalThis, 'EventSource', {
    configurable: true,
    writable: true,
    value: StubEventSource,
  });

  return {
    harness,
    restore: () => {
      Object.defineProperty(globalThis, 'EventSource', {
        configurable: true,
        writable: true,
        value: originalEventSource,
      });
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface MockReadinessOptions {
  hasActiveService?: boolean;
  hasAssignedServicePoint?: boolean;
  hasUpcomingShift?: boolean;
  hasActiveReceptionPoint?: boolean;
  failReadiness?: boolean;
}

function mockFetchSuccess(
  overrides: {
    alerts?: CounterOvertimeAlert[];
    readiness?: MockReadinessOptions;
    bootstrapStatus?: number;
  } = {}
) {
  const performance = {
    ...samplePerformance,
    counterOvertimeAlerts: overrides.alerts ?? sampleAlerts,
  };
  const readiness = {
    hasActiveService: true,
    hasAssignedServicePoint: true,
    hasUpcomingShift: true,
    hasActiveReceptionPoint: true,
    failReadiness: false,
    ...overrides.readiness,
  };
  const bootstrapStatus = overrides.bootstrapStatus ?? 204;
  const todayIso = getTenantTodayIso();

  return jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url === TENANT_DASHBOARD_BOOTSTRAP_PATH) {
      return new Response(null, { status: bootstrapStatus });
    }
    if (url === '/api/tenant/dashboard/overview') {
      return jsonResponse({ success: true, data: sampleOverview });
    }
    if (url === '/api/tenant/analytics/service-performance?preset=TODAY') {
      return jsonResponse({ success: true, data: performance });
    }
    if (
      url === '/api/tenant/services?status=ACTIVE&size=1&page=1' ||
      url === '/api/tenant/staff?role=SERVICE_POINT&size=100&page=1' ||
      url.startsWith('/api/tenant/calendar/shifts') ||
      url === '/api/tenant/reception-points'
    ) {
      if (readiness.failReadiness) {
        return jsonResponse({ success: false, errorCode: 'SYS_005', message: 'Lỗi hệ thống' }, 500);
      }
      if (url === '/api/tenant/services?status=ACTIVE&size=1&page=1') {
        return jsonResponse({
          success: true,
          data: {
            items: readiness.hasActiveService
              ? [
                  {
                    id: 'svc-1',
                    serviceCode: 'SVC-001',
                    serviceName: 'Khám tổng quát',
                    standardDuration: 20,
                    price: 150000,
                    status: 'ACTIVE',
                  },
                ]
              : [],
            page: 1,
            size: 1,
            totalElements: readiness.hasActiveService ? 1 : 0,
            totalPages: readiness.hasActiveService ? 1 : 0,
            clamped: false,
          },
        });
      }
      if (url === '/api/tenant/staff?role=SERVICE_POINT&size=100&page=1') {
        return jsonResponse({
          success: true,
          data: {
            items: readiness.hasAssignedServicePoint
              ? [
                  {
                    id: 'stf-1',
                    staffCode: 'STF-001',
                    fullName: 'Bác sĩ Lan',
                    email: 'lan@pk-alpha.vn',
                    phoneNumber: '0901234567',
                    role: 'SERVICE_POINT',
                    status: 'ACTIVE',
                    assignedServices: [
                      {
                        id: 'svc-1',
                        serviceCode: 'SVC-001',
                        serviceName: 'Khám tổng quát',
                        standardDuration: 20,
                        price: 150000,
                        status: 'ACTIVE',
                      },
                    ],
                  },
                ]
              : [],
            page: 1,
            size: 100,
            totalElements: readiness.hasAssignedServicePoint ? 1 : 0,
            totalPages: readiness.hasAssignedServicePoint ? 1 : 0,
            clamped: false,
          },
        });
      }
      if (url.startsWith('/api/tenant/calendar/shifts')) {
        return jsonResponse({
          success: true,
          data: readiness.hasUpcomingShift
            ? [
                {
                  id: 'sh-1',
                  staffId: 'stf-1',
                  serviceId: 'svc-1',
                  workDate: todayIso,
                  shiftStart: '08:00:00',
                  shiftEnd: '12:00:00',
                  status: 'SCHEDULED',
                },
              ]
            : [],
        });
      }
      if (url === '/api/tenant/reception-points') {
        return jsonResponse({
          success: true,
          data: readiness.hasActiveReceptionPoint
            ? [
                {
                  id: 'rp-1',
                  pointCode: 'LOBBY-01',
                  pointName: 'Sảnh chính',
                  qrMode: 'DYNAMIC',
                  rotationSeconds: 60,
                  status: 'ACTIVE',
                },
              ]
            : [],
        });
      }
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

describe('TenantAdminOverviewScreen', () => {
  let sseHarness: MockEventSourceHarness;
  let restoreEventSource: () => void;

  beforeEach(() => {
    const installed = installEventSourceHarness();
    sseHarness = installed.harness;
    restoreEventSource = installed.restore;
  });

  afterEach(() => {
    restoreEventSource();
    jest.restoreAllMocks();
  });

  it('renders the unified KPI ledger, connection badge, overtime alerts strip, and quick links', async () => {
    mockFetchSuccess();

    render(<TenantAdminOverviewScreen tenantSlug="pk-alpha" />, { wrapper: createWrapper() });

    expect(screen.getByText('Đang tải dữ liệu tổng quan vận hành…')).toBeInTheDocument();
    expect(await screen.findByText('42')).toBeInTheDocument();

    expect(screen.getByText('Tổng vé hôm nay')).toBeInTheDocument();
    expect(screen.getByText('Đặt hẹn')).toBeInTheDocument();
    expect(screen.getByText('17')).toBeInTheDocument();
    expect(screen.getByText('Vãng lai')).toBeInTheDocument();
    expect(screen.getByText('25')).toBeInTheDocument();

    expect(screen.getByText('Đang chờ và phục vụ')).toBeInTheDocument();
    expect(screen.getByText('Đang chờ')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('Đang phục vụ')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();

    expect(screen.getByText('Tỷ lệ vắng mặt')).toBeInTheDocument();
    expect(screen.getByText('12,5%')).toBeInTheDocument();
    const severityBadge = screen.getByText('Trung bình');
    expect(severityBadge).toHaveAttribute('data-no-show-severity', 'YELLOW');

    expect(screen.getByText('Thời gian phục vụ TB')).toBeInTheDocument();
    expect(screen.getByText('18 phút')).toBeInTheDocument();

    expect(screen.getByText('CSAT hôm nay')).toBeInTheDocument();
    expect(screen.getByText('4,6/5')).toBeInTheDocument();
    expect(screen.getByText('9 đánh giá')).toBeInTheDocument();

    expect(screen.getByText('Đang đồng bộ')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();

    const formattedGeneratedAt = formatBackendTimestamp(sampleOverview.generatedAt);
    expect(formattedGeneratedAt).not.toBeNull();
    expect(screen.getByText(formattedGeneratedAt ?? '')).toBeInTheDocument();

    const overtimeHeading = screen.getByText('Cảnh báo vượt định mức tại quầy');
    expect(overtimeHeading).toBeInTheDocument();
    const overtimePane = overtimeHeading.parentElement?.parentElement as HTMLElement;
    expect(within(overtimePane).getByText('Quầy phục vụ')).toBeInTheDocument();
    expect(within(overtimePane).getByText('Quầy 02')).toBeInTheDocument();
    expect(screen.getByText('Điểm phục vụ')).toBeInTheDocument();
    expect(screen.getByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.getByText('Dịch vụ')).toBeInTheDocument();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText('Vượt định mức liên tiếp')).toBeInTheDocument();
    expect(screen.getByText('3 vé')).toBeInTheDocument();
    expect(screen.getByText('Vé gần nhất')).toBeInTheDocument();
    expect(screen.getByText('A-015')).toBeInTheDocument();
    expect(screen.getByText('Thời gian thực tế')).toBeInTheDocument();
    expect(screen.getByText('25 phút')).toBeInTheDocument();
    expect(screen.getByText('Thời lượng chuẩn')).toBeInTheDocument();
    expect(screen.getByText('15 phút')).toBeInTheDocument();
    expect(screen.getByText('Ngưỡng vượt định mức')).toBeInTheDocument();
    expect(screen.getByText('30 phút')).toBeInTheDocument();
    expect(screen.getByText('Cảnh báo')).toHaveAttribute('data-overtime-severity', 'YELLOW');

    expect(screen.getByRole('link', { name: /Danh mục dịch vụ/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/services'
    );
    expect(screen.getByRole('link', { name: /^Nhân sự/ })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/staff'
    );
    expect(screen.getByRole('link', { name: /^Lịch ca làm việc/ })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/schedule'
    );
    expect(screen.getByRole('link', { name: /Điểm tiếp đón/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/reception-points'
    );
    expect(screen.getByRole('link', { name: /Tích hợp Widget/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/widget'
    );
    expect(screen.getByRole('link', { name: /Đăng nhập doanh nghiệp/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/sso'
    );
    expect(screen.getByRole('link', { name: /Phân tích và báo cáo/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/analytics'
    );
    expect(screen.getByRole('link', { name: /Đánh giá trải nghiệm/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/feedback'
    );
    expect(screen.getByRole('link', { name: /^Thông báo/ })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/notifications'
    );
  });

  it('updates KPI state for all seven DashboardSseEventResponse event types', async () => {
    mockFetchSuccess();
    render(<TenantAdminOverviewScreen tenantSlug="pk-alpha" />, {
      wrapper: createWrapper(),
    });
    expect(await screen.findByText('42')).toBeInTheDocument();
    await waitFor(() => expect(sseHarness.sources).toHaveLength(1));

    act(() => {
      latestSource(sseHarness.sources).emitOpen();
    });

    for (const [index, eventName] of DASHBOARD_SSE_EVENT_TYPES.entries()) {
      const updatedTotal = 100 + index;
      const occurredAt = `2026-12-05T08:0${index}:00`;
      const overview: TenantDashboardOverview = { ...sampleOverview, totalTickets: updatedTotal };

      act(() => {
        latestSource(sseHarness.sources).emitEvent(
          eventName,
          JSON.stringify({
            eventType: eventName,
            scope: 'TENANT',
            tenantCode: 'pk-alpha',
            occurredAt,
            tenantOverview: overview,
          }),
          `boot.${index + 1}`
        );
      });

      expect(await screen.findByText(String(updatedTotal))).toBeInTheDocument();
      const formattedOccurredAt = formatBackendTimestamp(occurredAt);
      expect(formattedOccurredAt).not.toBeNull();
      expect(screen.getByText(formattedOccurredAt ?? '')).toBeInTheDocument();
    }
  });

  it('renders the empty overtime alert state cleanly', async () => {
    mockFetchSuccess({ alerts: [] });

    render(<TenantAdminOverviewScreen tenantSlug="pk-alpha" />, { wrapper: createWrapper() });
    expect(await screen.findByText('42')).toBeInTheDocument();

    const overtimeHeading = screen.getByText('Cảnh báo vượt định mức tại quầy');
    expect(overtimeHeading).toBeInTheDocument();
    const overtimePane = overtimeHeading.parentElement?.parentElement as HTMLElement;
    expect(
      within(overtimePane).getByText('Không có cảnh báo vượt định mức tại quầy.')
    ).toBeInTheDocument();
    expect(within(overtimePane).queryByText('Quầy phục vụ')).not.toBeInTheDocument();
  });

  it('shows Mất kết nối and manual Làm mới, resetting the stream guard and refetching both endpoints once', async () => {
    const user = userEvent.setup();
    const fetchSpy = mockFetchSuccess({ bootstrapStatus: 403 });

    render(<TenantAdminOverviewScreen tenantSlug="pk-alpha" />, { wrapper: createWrapper() });
    expect(await screen.findByText('42')).toBeInTheDocument();

    expect(await screen.findByText('Mất kết nối')).toBeInTheDocument();
    const refreshButton = screen.getByRole('button', { name: 'Làm mới' });
    await user.click(refreshButton);

    await waitFor(() => {
      const overviewCalls = fetchSpy.mock.calls.filter(
        ([input]) => String(input) === '/api/tenant/dashboard/overview'
      );
      const performanceCalls = fetchSpy.mock.calls.filter(
        ([input]) => String(input) === '/api/tenant/analytics/service-performance?preset=TODAY'
      );
      const bootstrapCalls = fetchSpy.mock.calls.filter(
        ([input]) => String(input) === TENANT_DASHBOARD_BOOTSTRAP_PATH
      );
      expect(overviewCalls).toHaveLength(2);
      expect(performanceCalls).toHaveLength(2);
      expect(bootstrapCalls).toHaveLength(2);
    });
  });

  it('renders REST error messages in Vietnamese without exposing raw backend error codes', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === TENANT_DASHBOARD_BOOTSTRAP_PATH) {
        return new Response(null, { status: 204 });
      }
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
      return jsonResponse(
        {
          success: false,
          errorCode: 'DASH_001',
          message: 'Không thể tải hiệu suất dịch vụ. Vui lòng thử lại.',
        },
        400
      );
    });

    render(<TenantAdminOverviewScreen tenantSlug="pk-alpha" />, { wrapper: createWrapper() });

    expect(
      await screen.findByText('Không thể tải tổng quan vận hành. Vui lòng thử lại.')
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Không thể tải hiệu suất dịch vụ. Vui lòng thử lại.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/SYS_005/)).not.toBeInTheDocument();
    expect(screen.queryByText(/DASH_001/)).not.toBeInTheDocument();
  });

  it('renders a 0/4 setup checklist above KPIs for a brand-new tenant and allows collapsing', async () => {
    const user = userEvent.setup();
    mockFetchSuccess({
      readiness: {
        hasActiveService: false,
        hasAssignedServicePoint: false,
        hasUpcomingShift: false,
        hasActiveReceptionPoint: false,
      },
    });

    const { container } = render(<TenantAdminOverviewScreen tenantSlug="pk-alpha" />, {
      wrapper: createWrapper(),
    });

    expect(await screen.findByText('Thiết lập cơ sở để bắt đầu tiếp đón')).toBeInTheDocument();
    const checklist = container.querySelector('[data-setup-checklist="active"]');
    expect(checklist).not.toBeNull();
    const checklistScope = within(checklist as HTMLElement);
    expect(checklistScope.getByText('0/4 bước hoàn tất')).toBeInTheDocument();

    expect(checklistScope.getByRole('link', { name: /Tạo dịch vụ/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/services'
    );
    expect(checklistScope.getByRole('link', { name: /Quản lý nhân sự/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/staff'
    );
    expect(checklistScope.getByRole('link', { name: /Mở lịch ca/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/schedule'
    );
    expect(checklistScope.getByRole('link', { name: /Tạo điểm tiếp đón/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/reception-points'
    );

    // KPIs, overtime strip, and quick links remain accessible.
    expect(screen.getByText('Tổng vé hôm nay')).toBeInTheDocument();
    expect(screen.getByText('Cảnh báo vượt định mức tại quầy')).toBeInTheDocument();
    expect(screen.getByText('Điều hướng nhanh tài nguyên và cấu hình')).toBeInTheDocument();

    // Collapse and expand banner during partial setup.
    const collapseButton = screen.getByRole('button', { name: /Thu gọn/i });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
    expect(collapseButton).toHaveAttribute('aria-controls', 'setup-checklist-steps');
    expect(document.getElementById('setup-checklist-steps')).toBeInTheDocument();

    await user.click(collapseButton);
    expect(screen.queryByText(/Bước 1:/)).not.toBeInTheDocument();
    const expandButton = screen.getByRole('button', { name: /Mở rộng/i });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    expect(expandButton).not.toHaveAttribute('aria-controls');
    expect(document.getElementById('setup-checklist-steps')).toBeNull();

    await user.click(expandButton);
    expect(screen.getByText(/Bước 1:/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Thu gọn/i })).toHaveAttribute(
      'aria-controls',
      'setup-checklist-steps'
    );
    expect(document.getElementById('setup-checklist-steps')).toBeInTheDocument();
  });

  it('marks Step 1 complete and highlights Step 2 when an active service exists', async () => {
    mockFetchSuccess({
      readiness: {
        hasActiveService: true,
        hasAssignedServicePoint: false,
        hasUpcomingShift: false,
        hasActiveReceptionPoint: false,
      },
    });

    const { container } = render(<TenantAdminOverviewScreen tenantSlug="pk-alpha" />, {
      wrapper: createWrapper(),
    });

    expect(await screen.findByText('1/4 bước hoàn tất')).toBeInTheDocument();
    expect(container.querySelector('[data-setup-step="services"]')).toHaveAttribute(
      'data-setup-step-state',
      'completed'
    );
    expect(container.querySelector('[data-setup-step="staff"]')).toHaveAttribute(
      'data-setup-step-state',
      'next'
    );
  });

  it('hides the setup checklist automatically when all four steps are complete or when readiness fetches fail', async () => {
    mockFetchSuccess({
      readiness: {
        hasActiveService: true,
        hasAssignedServicePoint: true,
        hasUpcomingShift: true,
        hasActiveReceptionPoint: true,
      },
    });

    const { unmount } = render(<TenantAdminOverviewScreen tenantSlug="pk-alpha" />, {
      wrapper: createWrapper(),
    });
    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.queryByText('Thiết lập cơ sở để bắt đầu tiếp đón')).not.toBeInTheDocument();
    unmount();

    mockFetchSuccess({ readiness: { failReadiness: true } });
    render(<TenantAdminOverviewScreen tenantSlug="pk-alpha" />, { wrapper: createWrapper() });
    expect(await screen.findByText('42')).toBeInTheDocument();
    expect(screen.queryByText('Thiết lập cơ sở để bắt đầu tiếp đón')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
