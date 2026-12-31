import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

function renderQuotaScreen(tenants: TenantQuotaUsageRow[]) {
  mockQuotaFetch(tenants);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NuqsTestingAdapter hasMemory>
      <QueryClientProvider client={queryClient}>
        <QuotaWatchboardScreen />
      </QueryClientProvider>
    </NuqsTestingAdapter>
  );
}

type QuotaMetric = 'tickets' | 'staff';

const QUOTA_METRIC_NAME: Record<QuotaMetric, RegExp> = {
  tickets: /Hạn ngạch vé trong ngày/,
  staff: /Hạn ngạch nhân sự/,
};

function getQuotaRow(container: HTMLElement, tenantCode: string): HTMLElement {
  const row = container.querySelector<HTMLElement>(`tr[data-quota-row="${tenantCode}"]`);
  if (!row) {
    throw new Error(`Quota row ${tenantCode} not found`);
  }
  return row;
}

function getQuotaBar(row: HTMLElement, metric: QuotaMetric): HTMLElement {
  return within(row).getByRole('progressbar', { name: QUOTA_METRIC_NAME[metric] });
}

function getQuotaCell(row: HTMLElement, metric: QuotaMetric): HTMLElement {
  const cell = getQuotaBar(row, metric).closest('td');
  if (!cell) {
    throw new Error(`Quota cell for ${metric} not found`);
  }
  return cell as HTMLElement;
}

function expectQuotaAlert(
  row: HTMLElement,
  metric: QuotaMetric,
  label: string,
  barColorClass: string
) {
  const cell = getQuotaCell(row, metric);
  const statusLine = cell.querySelector('p');
  expect(statusLine).toHaveTextContent(label);
  const fill = getQuotaBar(row, metric).firstElementChild as HTMLElement;
  expect(fill.className.split(/\s+/)).toContain(barColorClass);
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

  it('keeps a healthy staff metric independent from a critical ticket metric', async () => {
    const { container } = renderQuotaScreen([
      {
        tenantId: 't-ticket-only',
        tenantCode: 'pk-ticket-only',
        tenantName: 'Phòng khám Vượt Vé',
        status: 'ACTIVE',
        dailyTicketsUsed: 95,
        dailyTicketQuota: 100,
        ticketUsagePercentage: 95,
        activeStaffCount: 2,
        maxStaffQuota: 20,
        staffUsagePercentage: 10,
        activeServicesCount: 1,
        maxServicesQuota: 20,
        quotaExceeded: true,
        alertLevel: 'CRITICAL',
      },
      {
        tenantId: 't-staff-only',
        tenantCode: 'pk-staff-only',
        tenantName: 'Phòng khám Vượt Nhân Sự',
        status: 'ACTIVE',
        dailyTicketsUsed: 20,
        dailyTicketQuota: 100,
        ticketUsagePercentage: 20,
        activeStaffCount: 20,
        maxStaffQuota: 20,
        staffUsagePercentage: 100,
        activeServicesCount: 1,
        maxServicesQuota: 20,
        quotaExceeded: false,
        alertLevel: 'CRITICAL',
      },
    ]);

    await waitFor(() => {
      expect(screen.getByText('Phòng khám Vượt Vé')).toBeInTheDocument();
    });

    const ticketOnlyRow = getQuotaRow(container, 'pk-ticket-only');
    expectQuotaAlert(ticketOnlyRow, 'tickets', 'Vượt ngưỡng', 'bg-nt-crimson-ink');
    expectQuotaAlert(ticketOnlyRow, 'staff', 'Bình thường', 'bg-nt-brand');
    expect(getQuotaBar(ticketOnlyRow, 'staff')).toHaveAttribute(
      'aria-valuetext',
      '2 / 20 (10%) — Bình thường'
    );

    const staffOnlyRow = getQuotaRow(container, 'pk-staff-only');
    expectQuotaAlert(staffOnlyRow, 'tickets', 'Bình thường', 'bg-nt-brand');
    expectQuotaAlert(staffOnlyRow, 'staff', 'Vượt ngưỡng', 'bg-nt-crimson-ink');
    expect(getQuotaBar(staffOnlyRow, 'staff')).toHaveAttribute('aria-valuenow', '100');
  });

  it('uses metric-specific warning thresholds and never applies quotaExceeded to staff', async () => {
    const { container } = renderQuotaScreen([
      {
        tenantId: 't-both-warning',
        tenantCode: 'pk-both-warning',
        tenantName: 'Phòng khám Cảnh Báo Cả Hai',
        status: 'ACTIVE',
        dailyTicketsUsed: 85,
        dailyTicketQuota: 100,
        ticketUsagePercentage: 85,
        activeStaffCount: 18,
        maxStaffQuota: 20,
        staffUsagePercentage: 90,
        activeServicesCount: 1,
        maxServicesQuota: 20,
        quotaExceeded: false,
        alertLevel: 'WARNING',
      },
      {
        tenantId: 't-both-normal',
        tenantCode: 'pk-both-normal',
        tenantName: 'Phòng khám Bình Thường',
        status: 'ACTIVE',
        dailyTicketsUsed: 84,
        dailyTicketQuota: 100,
        ticketUsagePercentage: 84,
        activeStaffCount: 89,
        maxStaffQuota: 100,
        staffUsagePercentage: 89,
        activeServicesCount: 1,
        maxServicesQuota: 20,
        quotaExceeded: false,
        alertLevel: 'NORMAL',
      },
      {
        tenantId: 't-exceeded-staff-warning',
        tenantCode: 'pk-exceeded-staff-warning',
        tenantName: 'Phòng khám Vé Vượt Nhân Sự Cảnh Báo',
        status: 'ACTIVE',
        dailyTicketsUsed: 95,
        dailyTicketQuota: 100,
        ticketUsagePercentage: 95,
        activeStaffCount: 95,
        maxStaffQuota: 100,
        staffUsagePercentage: 95,
        activeServicesCount: 1,
        maxServicesQuota: 20,
        quotaExceeded: true,
        alertLevel: 'CRITICAL',
      },
      {
        tenantId: 't-over-limit',
        tenantCode: 'pk-over-limit',
        tenantName: 'Phòng khám Vượt Định Mức',
        status: 'ACTIVE',
        dailyTicketsUsed: 150,
        dailyTicketQuota: 100,
        ticketUsagePercentage: 150,
        activeStaffCount: 120,
        maxStaffQuota: 100,
        staffUsagePercentage: 120,
        activeServicesCount: 1,
        maxServicesQuota: 20,
        quotaExceeded: true,
        alertLevel: 'CRITICAL',
      },
    ]);

    await waitFor(() => {
      expect(screen.getByText('Phòng khám Cảnh Báo Cả Hai')).toBeInTheDocument();
    });

    const warningRow = getQuotaRow(container, 'pk-both-warning');
    expectQuotaAlert(warningRow, 'tickets', 'Cảnh báo', 'bg-nt-amber-ink');
    expectQuotaAlert(warningRow, 'staff', 'Cảnh báo', 'bg-nt-amber-ink');

    const normalRow = getQuotaRow(container, 'pk-both-normal');
    expectQuotaAlert(normalRow, 'tickets', 'Bình thường', 'bg-nt-brand');
    expectQuotaAlert(normalRow, 'staff', 'Bình thường', 'bg-nt-brand');

    const exceededRow = getQuotaRow(container, 'pk-exceeded-staff-warning');
    expectQuotaAlert(exceededRow, 'tickets', 'Vượt ngưỡng', 'bg-nt-crimson-ink');
    expectQuotaAlert(exceededRow, 'staff', 'Cảnh báo', 'bg-nt-amber-ink');

    const overLimitRow = getQuotaRow(container, 'pk-over-limit');
    const overLimitTicketFill = getQuotaBar(overLimitRow, 'tickets')
      .firstElementChild as HTMLElement;
    expect(overLimitTicketFill).toHaveStyle({ width: '100%' });
    const overLimitStaffFill = getQuotaBar(overLimitRow, 'staff').firstElementChild as HTMLElement;
    expect(overLimitStaffFill).toHaveStyle({ width: '100%' });
    expect(getQuotaBar(overLimitRow, 'tickets')).toHaveAttribute('aria-valuenow', '100');
  });

  it('renders an unlimited staff quota as a neutral full bar without percentage or status line', async () => {
    const { container } = renderQuotaScreen([
      {
        tenantId: 't-unlimited-warning',
        tenantCode: 'pk-unlimited-warning',
        tenantName: 'Phòng khám Nhân Sự Không Giới Hạn Cảnh Báo',
        status: 'ACTIVE',
        dailyTicketsUsed: 170,
        dailyTicketQuota: 200,
        ticketUsagePercentage: 85,
        activeStaffCount: 7,
        maxStaffQuota: -1,
        staffUsagePercentage: 0,
        activeServicesCount: 1,
        maxServicesQuota: 20,
        quotaExceeded: false,
        alertLevel: 'WARNING',
      },
      {
        tenantId: 't-unlimited-critical',
        tenantCode: 'pk-unlimited-critical',
        tenantName: 'Phòng khám Nhân Sự Không Giới Hạn Vượt Ngưỡng',
        status: 'ACTIVE',
        dailyTicketsUsed: 150,
        dailyTicketQuota: 100,
        ticketUsagePercentage: 150,
        activeStaffCount: 12,
        maxStaffQuota: -1,
        staffUsagePercentage: 0,
        activeServicesCount: 1,
        maxServicesQuota: 20,
        quotaExceeded: true,
        alertLevel: 'CRITICAL',
      },
    ]);

    await waitFor(() => {
      expect(screen.getByText('Phòng khám Nhân Sự Không Giới Hạn Cảnh Báo')).toBeInTheDocument();
    });

    const warningRow = getQuotaRow(container, 'pk-unlimited-warning');
    expectQuotaAlert(warningRow, 'tickets', 'Cảnh báo', 'bg-nt-amber-ink');
    const warningStaffBar = getQuotaBar(warningRow, 'staff');
    expect(warningStaffBar).toHaveAttribute('aria-valuemin', '0');
    expect(warningStaffBar).toHaveAttribute('aria-valuemax', '100');
    expect(warningStaffBar).toHaveAttribute('aria-valuenow', '0');
    expect(warningStaffBar).toHaveAttribute('aria-valuetext', '7 nhân sự — Không giới hạn');
    const warningStaffFill = warningStaffBar.firstElementChild as HTMLElement;
    expect(warningStaffFill).toHaveAttribute('data-unlimited-bar', 'true');
    expect(warningStaffFill.className.split(/\s+/)).toContain('bg-nt-rule-strong');
    expect(warningStaffFill.className.split(/\s+/)).toContain('w-full');
    const warningStaffCell = getQuotaCell(warningRow, 'staff');
    expect(warningStaffCell).toHaveTextContent('7');
    expect(warningStaffCell).toHaveTextContent('Không giới hạn');
    expect(warningStaffCell).not.toHaveTextContent('%');
    expect(warningStaffCell.querySelectorAll('p')).toHaveLength(0);

    const criticalRow = getQuotaRow(container, 'pk-unlimited-critical');
    expectQuotaAlert(criticalRow, 'tickets', 'Vượt ngưỡng', 'bg-nt-crimson-ink');
    const criticalStaffBar = getQuotaBar(criticalRow, 'staff');
    expect(criticalStaffBar).toHaveAttribute('aria-valuenow', '0');
    expect(criticalStaffBar).toHaveAttribute('aria-valuetext', '12 nhân sự — Không giới hạn');
    const criticalStaffFill = criticalStaffBar.firstElementChild as HTMLElement;
    expect(criticalStaffFill).toHaveAttribute('data-unlimited-bar', 'true');
    const criticalStaffCell = getQuotaCell(criticalRow, 'staff');
    expect(criticalStaffCell).toHaveTextContent('Không giới hạn');
    expect(criticalStaffCell).not.toHaveTextContent('%');
    expect(criticalStaffCell.querySelectorAll('p')).toHaveLength(0);
  });
});
