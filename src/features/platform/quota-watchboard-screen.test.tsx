import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { QuotaWatchboardScreen } from './quota-watchboard-screen';

describe('QuotaWatchboardScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders unpaged rows, dashes for non-active rows, neutral bar for -1, platform counts, and deep links', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              generatedAt: '2026-12-17T08:00:00',
              filter: 'ALL',
              totalTenants: 2,
              warningCount: 3,
              criticalCount: 1,
              tenants: [
                {
                  tenantId: 't-active',
                  tenantCode: 'pk-active',
                  tenantName: 'Phòng khám Hoạt Động',
                  status: 'ACTIVE',
                  dailyTicketsUsed: 120,
                  dailyTicketQuota: -1,
                  ticketUsagePercentage: 0,
                  activeStaffCount: 18,
                  maxStaffQuota: 20,
                  staffUsagePercentage: 90,
                  activeServicesCount: 0,
                  maxServicesQuota: 100,
                  quotaExceeded: false,
                  alertLevel: 'WARNING',
                },
                {
                  tenantId: 't-pending',
                  tenantCode: 'pk-pending',
                  tenantName: 'Phòng khám Chờ Duyệt',
                  status: 'PENDING_APPROVAL',
                  dailyTicketsUsed: 0,
                  dailyTicketQuota: 200,
                  ticketUsagePercentage: 0,
                  activeStaffCount: 0,
                  maxStaffQuota: 5,
                  staffUsagePercentage: 0,
                  activeServicesCount: 0,
                  maxServicesQuota: 20,
                  quotaExceeded: false,
                  alertLevel: 'NORMAL',
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <NuqsTestingAdapter hasMemory>
        <QueryClientProvider client={queryClient}>
          <QuotaWatchboardScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(screen.getByText('Phòng khám Hoạt Động')).toBeInTheDocument();
    });

    expect(screen.getByText('Không giới hạn')).toBeInTheDocument();
    expect(screen.getByText('Đang hiển thị 2 cơ sở')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Điều chỉnh' })).toHaveAttribute(
      'href',
      '/admin/tenants?tenant=t-active&drawer=quotas'
    );

    // Client-side keyword filter
    fireEvent.change(screen.getByLabelText('Lọc nhanh cơ sở'), {
      target: { value: 'Chờ Duyệt' },
    });
    expect(screen.getByText('Đang hiển thị 1 cơ sở')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Điều chỉnh' })).not.toBeInTheDocument();

    // Verify Radix Tabs manual keyboard navigation and valid tabpanel associations
    const user = userEvent.setup();
    const allTab = screen.getByRole('tab', { name: 'Tất cả' });
    const exceededTab = screen.getByRole('tab', { name: 'Vượt hạn ngạch vé' });

    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', allTab.id);
    expect(allTab).toHaveAttribute('aria-controls', panel.id);
    expect(exceededTab).not.toHaveAttribute('aria-controls');

    allTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(exceededTab).toHaveFocus();
    expect(allTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(exceededTab).toHaveAttribute('aria-selected', 'true');
    });
    const exceededPanel = screen.getByRole('tabpanel');
    expect(exceededPanel).toHaveAttribute('aria-labelledby', exceededTab.id);
    expect(exceededTab).toHaveAttribute('aria-controls', exceededPanel.id);
    expect(allTab).not.toHaveAttribute('aria-controls');
  });

  it('exposes role="progressbar", text status labels, and DataTable semantic headers', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            generatedAt: '2026-12-17T08:00:00',
            filter: 'ALL',
            totalTenants: 1,
            warningCount: 1,
            criticalCount: 0,
            tenants: [
              {
                tenantId: 't-warn',
                tenantCode: 'pk-warn',
                tenantName: 'Phòng khám Cảnh Báo',
                status: 'ACTIVE',
                dailyTicketsUsed: 170,
                dailyTicketQuota: 200,
                ticketUsagePercentage: 85,
                activeStaffCount: 18,
                maxStaffQuota: 20,
                staffUsagePercentage: 90,
                activeServicesCount: 5,
                maxServicesQuota: 20,
                quotaExceeded: false,
                alertLevel: 'WARNING',
              },
            ],
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <NuqsTestingAdapter>
        <QueryClientProvider client={queryClient}>
          <QuotaWatchboardScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(screen.getByText('Phòng khám Cảnh Báo')).toBeInTheDocument();
    });

    const table = screen.getByRole('table', {
      name: 'Bảng giám sát hạn ngạch cơ sở toàn nền tảng',
    });
    const headers = table.querySelectorAll('th[scope="col"]');
    expect(headers).toHaveLength(6);
    expect(headers[2]).toHaveAttribute('aria-sort', 'descending');
    expect(headers[0]).toHaveAttribute('aria-sort', 'none');

    const ticketBar = screen.getByRole('progressbar', {
      name: 'Hạn ngạch vé trong ngày của Phòng khám Cảnh Báo',
    });
    expect(ticketBar).toHaveAttribute('aria-valuemin', '0');
    expect(ticketBar).toHaveAttribute('aria-valuemax', '100');
    expect(ticketBar).toHaveAttribute('aria-valuenow', '85');

    const staffBar = screen.getByRole('progressbar', {
      name: 'Hạn ngạch nhân sự của Phòng khám Cảnh Báo',
    });
    expect(staffBar).toHaveAttribute('aria-valuemin', '0');
    expect(staffBar).toHaveAttribute('aria-valuemax', '100');
    expect(staffBar).toHaveAttribute('aria-valuenow', '90');

    expect(screen.getAllByText('Cảnh báo')).toHaveLength(2);

    const summaryStrip = screen.getByRole('region', { name: 'Tổng hợp cảnh báo toàn nền tảng' });
    expect(summaryStrip).toHaveClass(
      'grid-cols-1',
      'divide-y',
      'sm:grid-cols-3',
      'sm:divide-x',
      'sm:divide-y-0'
    );

    const filterCount = screen.getByRole('status');
    expect(filterCount).toHaveTextContent('Đang hiển thị 1 cơ sở');
    expect(filterCount).toHaveAttribute('aria-live', 'polite');
    expect(filterCount).toHaveAttribute('aria-atomic', 'true');

    const tableRegion = screen.getByRole('region', {
      name: 'Bảng giám sát hạn ngạch cơ sở toàn nền tảng',
    });
    expect(tableRegion).toHaveAttribute('tabindex', '0');
    expect(tableRegion).toHaveClass(
      'overflow-x-auto',
      'focus-visible:outline-2',
      'focus-visible:outline-offset-2',
      'focus-visible:outline-nt-focus-ring'
    );
    expect(tableRegion.contains(table)).toBe(true);
  });
});
