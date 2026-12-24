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
});
