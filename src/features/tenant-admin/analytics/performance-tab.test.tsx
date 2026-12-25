import { render, screen } from '@testing-library/react';

import type { ServicePerformanceAnalytics } from '@/features/tenant-admin/overview/overview.schema';

import { PerformanceTab } from './performance-tab';

const baseAnalytics: ServicePerformanceAnalytics = {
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
      staffId: 'staff-2',
      staffCode: 'STAFF-0002',
      staffName: 'Lê Minh',
      servedCount: 10,
      avgServeMinutes: 12,
      overtimeCount: 1,
      totalFeedbackCount: 5,
      positiveFeedbackCount: 3,
      positiveFeedbackRate: 60,
    },
    {
      staffId: 'staff-null',
      staffCode: 'STAFF-0005',
      staffName: 'Không đánh giá',
      servedCount: 10,
      avgServeMinutes: 14,
      overtimeCount: 2,
      totalFeedbackCount: 0,
      positiveFeedbackCount: 0,
      positiveFeedbackRate: null,
    },
    {
      staffId: 'staff-1',
      staffCode: 'STAFF-0001',
      staffName: 'Bác sĩ Lan',
      servedCount: 10,
      avgServeMinutes: 11,
      overtimeCount: 0,
      totalFeedbackCount: 8,
      positiveFeedbackCount: 7,
      positiveFeedbackRate: 87.5,
    },
    {
      staffId: 'staff-zero',
      staffCode: 'STAFF-0000',
      staffName: 'Nguyễn Văn Bình',
      servedCount: 0,
      avgServeMinutes: 0,
      overtimeCount: 0,
      totalFeedbackCount: 2,
      positiveFeedbackCount: 2,
      positiveFeedbackRate: 100,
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

describe('PerformanceTab', () => {
  it('renders loading, empty, and error states cleanly', () => {
    const loading = render(<PerformanceTab analytics={undefined} isLoading errorMessage={null} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Đang tải dữ liệu hiệu suất dịch vụ và nhân sự…'
    );
    loading.unmount();

    const empty = render(
      <PerformanceTab analytics={undefined} isLoading={false} errorMessage={null} />
    );
    expect(empty.container).toBeEmptyDOMElement();
    empty.unmount();

    render(
      <PerformanceTab
        analytics={undefined}
        isLoading={false}
        errorMessage="Không thể tải dữ liệu hiệu suất dịch vụ và nhân sự. Vui lòng thử lại."
      />
    );
    expect(screen.getByTestId('performance-error')).toHaveTextContent(
      'Không thể tải dữ liệu hiệu suất dịch vụ và nhân sự. Vui lòng thử lại.'
    );
  });

  it('renders KPIs, zero-filled 0..23 hourly serve chart, and service variance table', () => {
    render(<PerformanceTab analytics={baseAnalytics} isLoading={false} errorMessage={null} />);

    expect(screen.getByTestId('performance-total-served')).toHaveTextContent('30');
    expect(screen.getByTestId('performance-avg-serve')).toHaveTextContent('18 phút');
    expect(screen.getByTestId('hourly-serve-chart')).toBeInTheDocument();
    const groups = screen.getAllByTestId('hourly-serve-bar-group');
    expect(groups).toHaveLength(24);
    expect(groups[9]).toHaveAttribute('data-hour-slot', '9');
    expect(groups[0]).toHaveAttribute('data-hour-slot', '0');
    expect(groups[23]).toHaveAttribute('data-hour-slot', '23');

    expect(screen.getByTestId('service-variance-row')).toHaveTextContent('SVC-001');
    expect(screen.getByTestId('service-variance-row')).toHaveTextContent('Khám tổng quát');
    expect(screen.getByTestId('service-variance-row')).toHaveTextContent('15 phút');
    expect(screen.getByTestId('service-variance-row')).toHaveTextContent('18 phút');
    expect(screen.getByTestId('service-variance-row')).toHaveTextContent('13,3%');

    const varianceRegion = screen.getByRole('region', {
      name: 'Bảng chênh lệch thời lượng dịch vụ',
    });
    expect(varianceRegion).toHaveAttribute('tabindex', '0');
    expect(varianceRegion).toHaveClass('focus-visible:outline-nt-focus-ring');

    const leaderboardRegion = screen.getByRole('region', {
      name: 'Bảng dữ liệu xếp hạng nhân sự',
    });
    expect(leaderboardRegion).toHaveAttribute('tabindex', '0');
    expect(leaderboardRegion).toHaveClass('focus-visible:outline-nt-focus-ring');
  });

  it('renders counter overtime alerts with canonical glossary terms', () => {
    render(<PerformanceTab analytics={baseAnalytics} isLoading={false} errorMessage={null} />);

    expect(screen.getByText('Cảnh báo vượt định mức tại quầy')).toBeInTheDocument();
    expect(screen.getByText('Cảnh báo vượt định mức')).toBeInTheDocument();
    expect(screen.getByText('Quầy phục vụ')).toBeInTheDocument();
    expect(screen.getAllByText('Điểm phục vụ').length).toBeGreaterThan(0);
    expect(screen.getByText('Quầy 02')).toBeInTheDocument();
    expect(screen.getAllByText('Bác sĩ Lan').length).toBeGreaterThan(0);
    expect(screen.getByText('A-015')).toBeInTheDocument();
    expect(screen.getByText('3 vé')).toBeInTheDocument();
  });

  it('renders leaderboard sorted client-side and marks zero-served rows with Chưa phục vụ badge', () => {
    render(<PerformanceTab analytics={baseAnalytics} isLoading={false} errorMessage={null} />);

    const rows = screen.getAllByTestId('staff-leaderboard-row');
    expect(rows.map((row) => row.getAttribute('data-staff-code'))).toEqual([
      'STAFF-0001',
      'STAFF-0002',
      'STAFF-0005',
      'STAFF-0000',
    ]);
    expect(rows[0]).toHaveTextContent('87,5%');
    expect(rows[2]).toHaveTextContent('—');
    expect(rows[3]).toHaveTextContent('Chưa phục vụ');
    expect(screen.getAllByText('Chưa phục vụ')).toHaveLength(1);
  });

  it('renders empty states for alerts, service variances, and staff leaderboard', () => {
    render(
      <PerformanceTab
        analytics={{
          ...baseAnalytics,
          serviceVariances: [],
          staffLeaderboard: [],
          counterOvertimeAlerts: [],
        }}
        isLoading={false}
        errorMessage={null}
      />
    );

    expect(screen.getByText('Không có cảnh báo vượt định mức tại quầy.')).toBeInTheDocument();
    expect(screen.getByText('Không có dữ liệu chênh lệch theo dịch vụ.')).toBeInTheDocument();
    expect(screen.getByText('Không có dữ liệu nhân sự.')).toBeInTheDocument();
  });

  it('renders fallback markers for missing optional row fields', () => {
    render(
      <PerformanceTab
        analytics={{
          ...baseAnalytics,
          serviceVariances: [
            {
              serviceId: null,
              serviceCode: null,
              serviceName: null,
              standardDurationMinutes: 0,
              actualAvgServeMinutes: 0,
              varianceMinutes: 0,
              servedCount: 0,
              overtimeCount: 0,
              overtimeRate: 0,
            },
          ],
          staffLeaderboard: [
            {
              staffId: null,
              staffCode: null,
              staffName: null,
              servedCount: 0,
              avgServeMinutes: 0,
              overtimeCount: 0,
              totalFeedbackCount: 0,
              positiveFeedbackCount: 0,
              positiveFeedbackRate: undefined,
            },
          ],
          counterOvertimeAlerts: [
            {
              counterKey: null,
              counterLabel: null,
              providerId: null,
              providerName: null,
              serviceName: null,
              consecutiveOvertimeCount: 0,
              standardDurationMinutes: 0,
              thresholdMinutes: 0,
              lastTicketCode: null,
              lastActualMinutes: 0,
              severity: 'UNKNOWN',
            },
          ],
        }}
        isLoading={false}
        errorMessage={null}
      />
    );

    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
    expect(screen.getByTestId('staff-leaderboard-row')).toHaveTextContent('Chưa phục vụ');
    expect(screen.getByText('Chưa phục vụ', { selector: 'span' })).toBeInTheDocument();
  });
});
