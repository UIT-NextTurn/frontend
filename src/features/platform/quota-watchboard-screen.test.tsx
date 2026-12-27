import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter, type UrlUpdateEvent } from 'nuqs/adapters/testing';

import { QuotaWatchboardScreen, type TenantQuotaUsageRow } from './quota-watchboard-screen';

function createMockTenants(count: number): TenantQuotaUsageRow[] {
  const rows: TenantQuotaUsageRow[] = [];
  for (let index = 0; index < count; index += 1) {
    const num = index + 1;
    const padded = String(num).padStart(2, '0');
    rows.push({
      tenantId: `t-${padded}`,
      tenantCode: `pk-${padded}`,
      tenantName: `Cơ sở ${padded}`,
      status: 'ACTIVE',
      dailyTicketsUsed: 100 - index,
      dailyTicketQuota: 100,
      ticketUsagePercentage: 100 - index,
      activeStaffCount: 5,
      maxStaffQuota: 20,
      staffUsagePercentage: 25,
      activeServicesCount: 3,
      maxServicesQuota: 20,
      quotaExceeded: index === 0,
      alertLevel: index === 0 ? 'CRITICAL' : 'NORMAL',
    });
  }
  return rows;
}

function mockQuotaFetch(tenants: TenantQuotaUsageRow[]) {
  return jest.spyOn(global, 'fetch').mockImplementation(
    async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            generatedAt: '2026-12-17T08:00:00',
            filter: 'ALL',
            totalTenants: tenants.length,
            warningCount: 0,
            criticalCount: 1,
            tenants,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
  );
}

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

    const summary = screen.getByRole('region', { name: 'Tổng hợp cảnh báo toàn nền tảng' });
    const summaryClasses = summary.className.split(/\s+/);
    expect(summaryClasses).toContain('grid-cols-1');
    expect(summaryClasses).toContain('divide-y');
    expect(summaryClasses).toContain('sm:grid-cols-3');
    expect(summaryClasses).toContain('sm:divide-x');
    expect(summaryClasses).toContain('sm:divide-y-0');
    expect(summaryClasses).not.toContain('grid-cols-3');
    expect(summaryClasses).not.toContain('divide-x');
  });

  it('paginates rows to 20 per page by default and navigates with Trang trước / Trang sau', async () => {
    mockQuotaFetch(createMockTenants(25));
    const onUrlUpdate = jest.fn<void, [UrlUpdateEvent]>();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { container } = render(
      <NuqsTestingAdapter hasMemory onUrlUpdate={onUrlUpdate}>
        <QueryClientProvider client={queryClient}>
          <QuotaWatchboardScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(screen.getByText('Cơ sở 01')).toBeInTheDocument();
    });

    expect(container.querySelectorAll('tr[data-quota-row]')).toHaveLength(20);
    expect(screen.getByText('Đang hiển thị 1–20 / 25 cơ sở (Trang 1/2)')).toBeInTheDocument();
    expect(screen.getByText('Tổng số: 25 cơ sở · Trang 1/2')).toBeInTheDocument();

    const prevButton = screen.getByRole('button', { name: 'Trang trước' });
    const nextButton = screen.getByRole('button', { name: 'Trang sau' });
    expect(prevButton).toBeDisabled();
    expect(nextButton).toBeEnabled();

    fireEvent.click(nextButton);

    await waitFor(() => {
      expect(screen.getByText('Cơ sở 21')).toBeInTheDocument();
    });
    expect(container.querySelectorAll('tr[data-quota-row]')).toHaveLength(5);
    expect(screen.queryByText('Cơ sở 01')).not.toBeInTheDocument();
    expect(screen.getByText('Đang hiển thị 21–25 / 25 cơ sở (Trang 2/2)')).toBeInTheDocument();
    expect(screen.getByText('Tổng số: 25 cơ sở · Trang 2/2')).toBeInTheDocument();
    expect(prevButton).toBeEnabled();
    expect(nextButton).toBeDisabled();
    expect(onUrlUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ queryString: '?page=2' })
    );

    fireEvent.click(prevButton);

    await waitFor(() => {
      expect(screen.getByText('Cơ sở 01')).toBeInTheDocument();
    });
    expect(container.querySelectorAll('tr[data-quota-row]')).toHaveLength(20);
    expect(prevButton).toBeDisabled();
    expect(nextButton).toBeEnabled();
    expect(onUrlUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ queryString: '' }));
  });

  it('changes page size between 20, 50, and 100, updates URL, and resets page to 1', async () => {
    mockQuotaFetch(createMockTenants(25));
    const onUrlUpdate = jest.fn<void, [UrlUpdateEvent]>();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { container } = render(
      <NuqsTestingAdapter hasMemory searchParams="?page=2" onUrlUpdate={onUrlUpdate}>
        <QueryClientProvider client={queryClient}>
          <QuotaWatchboardScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(screen.getByText('Cơ sở 21')).toBeInTheDocument();
    });
    expect(container.querySelectorAll('tr[data-quota-row]')).toHaveLength(5);

    const sizeSelect = screen.getByLabelText('Số dòng mỗi trang');
    fireEvent.change(sizeSelect, { target: { value: '50' } });

    await waitFor(() => {
      expect(container.querySelectorAll('tr[data-quota-row]')).toHaveLength(25);
    });
    expect(screen.getByText('Đang hiển thị 25 cơ sở')).toBeInTheDocument();
    expect(screen.getByText('Tổng số: 25 cơ sở · Trang 1/1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
    expect(onUrlUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ queryString: '?size=50' })
    );

    fireEvent.change(sizeSelect, { target: { value: '100' } });
    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({ queryString: '?size=100' })
      );
    });
  });

  it('resets page to 1 when keyword, sortKey, sortDir, or filter changes', async () => {
    mockQuotaFetch(createMockTenants(25));
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <NuqsTestingAdapter hasMemory searchParams="?page=2">
        <QueryClientProvider client={queryClient}>
          <QuotaWatchboardScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(screen.getByText('Tổng số: 25 cơ sở · Trang 2/2')).toBeInTheDocument();
    });

    // Keyword change resets page to 1
    fireEvent.change(screen.getByLabelText('Lọc nhanh cơ sở'), {
      target: { value: 'Cơ sở' },
    });
    await waitFor(() => {
      expect(screen.getByText('Tổng số: 25 cơ sở · Trang 1/2')).toBeInTheDocument();
    });

    // Navigate back to page 2, then change sortKey
    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => {
      expect(screen.getByText('Tổng số: 25 cơ sở · Trang 2/2')).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText('Sắp xếp hạn ngạch'), {
      target: { value: 'tenantName' },
    });
    await waitFor(() => {
      expect(screen.getByText('Tổng số: 25 cơ sở · Trang 1/2')).toBeInTheDocument();
    });

    // Navigate back to page 2, then toggle sortDir
    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => {
      expect(screen.getByText('Tổng số: 25 cơ sở · Trang 2/2')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Giảm dần' }));
    await waitFor(() => {
      expect(screen.getByText('Tổng số: 25 cơ sở · Trang 1/2')).toBeInTheDocument();
    });

    // Navigate back to page 2, then switch filter tab
    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => {
      expect(screen.getByText('Tổng số: 25 cơ sở · Trang 2/2')).toBeInTheDocument();
    });
    await user.click(screen.getByRole('tab', { name: 'Vượt hạn ngạch vé' }));
    await waitFor(() => {
      expect(screen.getByText('Tổng số: 25 cơ sở · Trang 1/2')).toBeInTheDocument();
    });
  });

  it('restores page, size, and filter from URL and clamps out-of-range page and invalid size', async () => {
    const fetchSpy = mockQuotaFetch(createMockTenants(25));
    const onUrlUpdate = jest.fn<void, [UrlUpdateEvent]>();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { container } = render(
      <NuqsTestingAdapter
        hasMemory
        searchParams="?filter=TICKET_EXCEEDED&page=99&size=35"
        onUrlUpdate={onUrlUpdate}
      >
        <QueryClientProvider client={queryClient}>
          <QuotaWatchboardScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(screen.getByText('Cơ sở 21')).toBeInTheDocument();
    });

    expect(fetchSpy).toHaveBeenCalledWith('/api/admin/quotas?filter=TICKET_EXCEEDED', {
      cache: 'no-store',
    });
    expect(container.querySelectorAll('tr[data-quota-row]')).toHaveLength(5);
    expect(screen.getByText('Tổng số: 25 cơ sở · Trang 2/2')).toBeInTheDocument();
    expect(screen.getByLabelText('Số dòng mỗi trang')).toHaveValue('20');
    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({ queryString: '?filter=TICKET_EXCEEDED&page=2' })
      );
    });
  });

  it('renders QueryErrorBanner with inline retry on fetch failure and recovers on retry', async () => {
    const user = userEvent.setup();
    let attempts = 0;
    jest.spyOn(global, 'fetch').mockImplementation(async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response(JSON.stringify({ success: false }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            generatedAt: '2026-12-17T08:00:00',
            filter: 'ALL',
            totalTenants: 1,
            warningCount: 0,
            criticalCount: 0,
            tenants: createMockTenants(1),
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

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

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Không thể tải bảng giám sát hạn ngạch. Vui lòng thử lại sau.');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Cơ sở 01')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(attempts).toBe(2);
  });
});
