import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { notifyPortalSessionExpired } from '@/features/auth/portal-session-guard';

import {
  QUOTA_ELEVATION_RETRY_FAILED_MESSAGE,
  QUOTA_ELEVATION_WARNING_MESSAGE,
} from './tenant.types';
import { TenantLifecycleScreen } from './tenant-lifecycle-screen';

jest.mock('@/features/auth/portal-session-guard', () => {
  const actual = jest.requireActual('@/features/auth/portal-session-guard');
  return {
    ...actual,
    notifyPortalSessionExpired: jest.fn(),
  };
});

function makeTenantsListPayload() {
  return {
    success: true,
    data: {
      items: [
        {
          id: 't-pending',
          tenantCode: 'pk-pending',
          tenantName: 'Phòng khám Chờ Duyệt',
          adminEmail: 'pending@pk.vn',
          phoneNumber: '0901234567',
          status: 'PENDING_APPROVAL',
          activeStaffCount: 0,
          todayTicketsCount: 0,
          quotas: { maxStaffs: 5, dailyTicketQuota: 200, maxServices: 20, maxAppointments: 500 },
        },
        {
          id: 't-active',
          tenantCode: 'pk-active',
          tenantName: 'Phòng khám Hoạt Động',
          adminEmail: 'active@pk.vn',
          phoneNumber: '0912345678',
          status: 'ACTIVE',
          activeStaffCount: 12,
          todayTicketsCount: 45,
          quotas: {
            maxStaffs: 200,
            dailyTicketQuota: 10000,
            maxServices: 100,
            maxAppointments: 25000,
          },
        },
        {
          id: 't-suspended',
          tenantCode: 'pk-suspended',
          tenantName: 'Phòng khám Tạm Ngưng',
          status: 'SUSPENDED',
          activeStaffCount: 3,
          todayTicketsCount: 0,
          quotas: {
            maxStaffs: 200,
            dailyTicketQuota: 10000,
            maxServices: 100,
            maxAppointments: 25000,
          },
        },
        {
          id: 't-rejected',
          tenantCode: 'pk-rejected',
          tenantName: 'Phòng khám Từ Chối',
          status: 'REJECTED',
          rejectionReason: 'Thiếu giấy phép',
        },
      ],
      page: 1,
      size: 20,
      totalElements: 4,
      totalPages: 1,
      clamped: false,
    },
  };
}

function renderScreen(searchParams?: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NuqsTestingAdapter searchParams={searchParams} hasMemory>
      <QueryClientProvider client={queryClient}>
        <TenantLifecycleScreen />
      </QueryClientProvider>
    </NuqsTestingAdapter>
  );
}

describe('TenantLifecycleScreen', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    jest.mocked(notifyPortalSessionExpired).mockClear();
  });

  it('renders status-gated actions, dashes for PENDING_APPROVAL/REJECTED, and handles approve partial quota warning + retry', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/approve')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: { id: 't-pending', status: 'ACTIVE' },
            warning: {
              code: 'QUOTA_ELEVATION_FAILED',
              message: QUOTA_ELEVATION_WARNING_MESSAGE,
              retryable: true,
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/quotas') && init?.method === 'PUT') {
        return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
      }
      if (url.includes('limit=1')) {
        return new Response(
          JSON.stringify({ success: true, data: { totalElements: 1, items: [] } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify(makeTenantsListPayload()), { status: 200 });
    });

    renderScreen();

    await waitFor(() => {
      expect(screen.getByText('Phòng khám Chờ Duyệt')).toBeInTheDocument();
    });

    // Click Approve on PENDING_APPROVAL row -> partial failure warning appears alongside success toast
    fireEvent.click(screen.getByRole('button', { name: 'Phê duyệt' }));

    await waitFor(() => {
      expect(screen.getByText('Đã phê duyệt cơ sở.')).toBeInTheDocument();
      expect(screen.getByText(QUOTA_ELEVATION_WARNING_MESSAGE)).toBeInTheDocument();
    });

    // Retry Standard Quota succeeds
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng hạn ngạch chuẩn' }));
    await waitFor(() => {
      expect(screen.getByText('Đã cập nhật hạn ngạch.')).toBeInTheDocument();
    });
  });

  it('handles delete 409 TENANT_016 keeping dialog open with Tạm ngưng cơ sở for ACTIVE tenant, and opens provisioning modal', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/admin/tenants/t-active') && init?.method === 'DELETE') {
        return new Response(
          JSON.stringify({
            success: false,
            errorCode: 'TENANT_016',
            message: 'Không thể xóa cơ sở vì đã có vé, lịch hẹn hoặc đánh giá.',
          }),
          { status: 409 }
        );
      }
      if (url.includes('/suspend')) {
        return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
      }
      if (url.includes('/api/admin/tenants/t-active') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({ success: true, data: makeTenantsListPayload().data.items[1] }),
          { status: 200 }
        );
      }
      if (url.includes('limit=1')) {
        return new Response(
          JSON.stringify({ success: true, data: { totalElements: 1, items: [] } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify(makeTenantsListPayload()), { status: 200 });
    });

    renderScreen();

    await waitFor(() => {
      expect(screen.getByText('Phòng khám Hoạt Động')).toBeInTheDocument();
    });

    // Open delete on ACTIVE row (first Xóa button in table)
    const deleteButtons = screen.getAllByRole('button', { name: 'Xóa' });
    fireEvent.click(deleteButtons[0]!);

    await waitFor(() => {
      expect(screen.getByText('Xóa cơ sở', { selector: 'h2' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Xóa cơ sở' }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith('/api/admin/tenants/t-active', { method: 'DELETE' });
    });

    await waitFor(() => {
      expect(
        screen.getByText(/Không thể xóa cơ sở vì đã có phiếu thứ tự, lịch hẹn hoặc đánh giá/)
      ).toBeInTheDocument();
    });

    // Switch to suspend confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Tạm ngưng cơ sở' }));
    await waitFor(() => {
      expect(screen.getByText('Tạm ngưng hoạt động cơ sở')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tạm ngưng cơ sở' }));
    await waitFor(() => {
      expect(screen.getByText('Đã tạm ngưng cơ sở.')).toBeInTheDocument();
    });

    // Open direct provisioning modal
    fireEvent.click(screen.getByRole('button', { name: 'Tạo cơ sở mới' }));
    expect(screen.getByText('Tạo cơ sở trực tiếp')).toBeInTheDocument();
  });

  it('supports manual keyboard tab navigation, valid tabpanel semantics, and omits dangling aria-controls', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify(makeTenantsListPayload()), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
    );

    renderScreen();

    const allTab = await screen.findByRole('tab', { name: 'Tất cả' });
    const pendingTab = screen.getByRole('tab', { name: /Chờ phê duyệt/ });

    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('aria-labelledby', allTab.id);
    expect(allTab).toHaveAttribute('aria-controls', panel.id);
    expect(pendingTab).not.toHaveAttribute('aria-controls');

    allTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(pendingTab).toHaveFocus();
    expect(allTab).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(pendingTab).toHaveAttribute('aria-selected', 'true');
    });
    const pendingPanel = screen.getByRole('tabpanel');
    expect(pendingPanel).toHaveAttribute('aria-labelledby', pendingTab.id);
    expect(pendingTab).toHaveAttribute('aria-controls', pendingPanel.id);
    expect(allTab).not.toHaveAttribute('aria-controls');
  });

  it('shows QueryErrorBanner with inline retry on /api/admin/tenants 500 and hides empty-table message', async () => {
    const user = userEvent.setup();
    let listAttempts = 0;

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('limit=1')) {
        return new Response(
          JSON.stringify({ success: true, data: { totalElements: 0, items: [] } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      listAttempts += 1;
      if (listAttempts === 1) {
        return new Response(JSON.stringify({ success: false, message: 'Server error' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(makeTenantsListPayload()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderScreen();

    const errorBanner = await screen.findByTestId('tenant-list-error');
    expect(errorBanner).toHaveAttribute('role', 'alert');
    expect(errorBanner).toHaveTextContent('Không thể tải danh sách cơ sở.');
    expect(
      screen.queryByText('Không có cơ sở nào phù hợp với bộ lọc hiện tại.')
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Phòng khám Hoạt Động')).toBeInTheDocument();
    expect(screen.queryByTestId('tenant-list-error')).not.toBeInTheDocument();
    expect(listAttempts).toBe(2);
  });

  it('shows a dismissible page-level QueryErrorBanner when direct row approval fails with a non-TENANT_019 error', async () => {
    const user = userEvent.setup();

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/approve')) {
        return new Response(
          JSON.stringify({
            success: false,
            errorCode: 'SYS_500',
            message: 'Không thể phê duyệt cơ sở do lỗi máy chủ.',
          }),
          { status: 500, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.includes('limit=1')) {
        return new Response(
          JSON.stringify({ success: true, data: { totalElements: 1, items: [] } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify(makeTenantsListPayload()), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderScreen();

    const approveButton = await screen.findByRole('button', { name: 'Phê duyệt' });
    await user.click(approveButton);

    const actionBanner = await screen.findByTestId('tenant-action-error');
    expect(actionBanner).toHaveAttribute('role', 'alert');
    expect(actionBanner).toHaveTextContent('Không thể phê duyệt cơ sở do lỗi máy chủ.');

    await user.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByTestId('tenant-action-error')).not.toBeInTheDocument();
  });

  it('notifies PortalSessionGuard on HTTP 401 with empty body across approve, reject, delete, status transition, and quota retry mutations', async () => {
    const user = userEvent.setup();
    const notifySpy = jest.mocked(notifyPortalSessionExpired);

    let approveAttempts = 0;
    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/approve')) {
        approveAttempts += 1;
        if (approveAttempts === 1) {
          return new Response(null, { status: 401 });
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: { id: 't-pending', status: 'ACTIVE' },
            warning: {
              code: 'QUOTA_ELEVATION_FAILED',
              message: QUOTA_ELEVATION_WARNING_MESSAGE,
              retryable: true,
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/quotas') && init?.method === 'PUT') {
        return new Response(null, { status: 401 });
      }
      if (url.includes('/reject')) {
        return new Response(null, { status: 401 });
      }
      if (url.includes('/api/admin/tenants/t-active') && init?.method === 'DELETE') {
        return new Response(null, { status: 401 });
      }
      if (url.includes('/suspend')) {
        return new Response(null, { status: 401 });
      }
      if (url.includes('/api/admin/tenants/t-') && (!init?.method || init.method === 'GET')) {
        const tenantId = url.split('/').pop();
        const matched = makeTenantsListPayload().data.items.find((item) => item.id === tenantId);
        return new Response(JSON.stringify({ success: true, data: matched }), { status: 200 });
      }
      if (url.includes('limit=1')) {
        return new Response(
          JSON.stringify({ success: true, data: { totalElements: 1, items: [] } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify(makeTenantsListPayload()), { status: 200 });
    });

    renderScreen();

    // 1. Approve -> 401 with empty body
    await user.click(await screen.findByRole('button', { name: 'Phê duyệt' }));
    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByTestId('tenant-action-error')).not.toBeInTheDocument();

    // 2. Approve returns quota warning, then Retry Standard Quota -> 401 with empty body
    await user.click(screen.getByRole('button', { name: 'Phê duyệt' }));
    expect(await screen.findByText(QUOTA_ELEVATION_WARNING_MESSAGE)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Áp dụng hạn ngạch chuẩn' }));
    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByText(QUOTA_ELEVATION_RETRY_FAILED_MESSAGE)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mở ngăn hạn ngạch' })).not.toBeInTheDocument();

    // 3. Reject -> 401 with empty body
    await user.click(screen.getByRole('button', { name: 'Từ chối' }));
    await user.type(
      await screen.findByLabelText('Lý do từ chối (tối đa 500 ký tự) *'),
      'Hồ sơ không hợp lệ'
    );
    await user.click(screen.getByRole('button', { name: 'Xác nhận từ chối' }));
    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledTimes(3);
    });
    expect(screen.queryByText(/Không thể từ chối hồ sơ/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Không thể kết nối/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hủy' }));

    // 4. Delete -> 401 with empty body
    const deleteButtons = screen.getAllByRole('button', { name: 'Xóa' });
    await user.click(deleteButtons[0]!);
    await user.click(await screen.findByRole('button', { name: 'Xóa cơ sở' }));
    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledTimes(4);
    });
    expect(screen.queryByText(/Không thể xóa cơ sở/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Không thể kết nối/)).not.toBeInTheDocument();
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Đóng' }));

    // 5. Status transition (suspend) -> 401 with empty body
    await user.click(screen.getByRole('button', { name: 'Tạm ngưng' }));
    await user.click(await screen.findByRole('button', { name: 'Tạm ngưng cơ sở' }));
    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledTimes(5);
    });
    expect(screen.queryByText(/Không thể cập nhật trạng thái cơ sở/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Không thể kết nối/)).not.toBeInTheDocument();
  });

  it('notifies PortalSessionGuard on HTTP 401 with empty body for deep-linked tenant fetch', async () => {
    const notifySpy = jest.mocked(notifyPortalSessionExpired);

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/admin/tenants/t-deep-linked') {
        return new Response(null, { status: 401 });
      }
      if (url.includes('limit=1')) {
        return new Response(
          JSON.stringify({ success: true, data: { totalElements: 1, items: [] } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify(makeTenantsListPayload()), { status: 200 });
    });

    renderScreen('tenant=t-deep-linked&drawer=detail');

    await waitFor(() => {
      expect(notifySpy).toHaveBeenCalledTimes(1);
    });
  });

  it('syncs search input and list query on external URL clearing and replacement without reverting', async () => {
    const onUrlUpdate = jest.fn();
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('limit=1')) {
        return new Response(
          JSON.stringify({ success: true, data: { totalElements: 1, items: [] } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify(makeTenantsListPayload()), { status: 200 });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <NuqsTestingAdapter searchParams="?keyword=cardio" hasMemory onUrlUpdate={onUrlUpdate}>
        <QueryClientProvider client={queryClient}>
          <TenantLifecycleScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    const searchInput = await screen.findByLabelText('Tìm kiếm cơ sở');
    expect(searchInput).toHaveValue('cardio');
    await waitFor(() => {
      expect(fetchSpy.mock.calls.some(([input]) => String(input).includes('keyword=cardio'))).toBe(
        true
      );
    });

    // External navigation clears keyword.
    rerender(
      <NuqsTestingAdapter searchParams="" hasMemory onUrlUpdate={onUrlUpdate}>
        <QueryClientProvider client={queryClient}>
          <TenantLifecycleScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(searchInput).toHaveValue('');
      expect(
        fetchSpy.mock.calls.some(([input]) => {
          const url = String(input);
          return (
            url.startsWith('/api/admin/tenants?') &&
            !url.includes('limit=1') &&
            !url.includes('keyword=')
          );
        })
      ).toBe(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onUrlUpdate).not.toHaveBeenCalled();

    // External navigation replaces keyword with dental.
    rerender(
      <NuqsTestingAdapter searchParams="?keyword=dental" hasMemory onUrlUpdate={onUrlUpdate}>
        <QueryClientProvider client={queryClient}>
          <TenantLifecycleScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    await waitFor(() => {
      expect(searchInput).toHaveValue('dental');
      expect(fetchSpy.mock.calls.some(([input]) => String(input).includes('keyword=dental'))).toBe(
        true
      );
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });

  it('cancels a pending debounced search when external URL navigation occurs before 300ms', async () => {
    jest.useFakeTimers();
    const onUrlUpdate = jest.fn();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('limit=1')) {
        return new Response(
          JSON.stringify({ success: true, data: { totalElements: 1, items: [] } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify(makeTenantsListPayload()), { status: 200 });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    const { rerender } = render(
      <NuqsTestingAdapter searchParams="?keyword=cardio" hasMemory onUrlUpdate={onUrlUpdate}>
        <QueryClientProvider client={queryClient}>
          <TenantLifecycleScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    const searchInput = screen.getByLabelText('Tìm kiếm cơ sở');
    expect(searchInput).toHaveValue('cardio');

    fireEvent.change(searchInput, { target: { value: 'pending-term' } });
    expect(searchInput).toHaveValue('pending-term');

    await act(async () => {
      jest.advanceTimersByTime(150);
    });

    rerender(
      <NuqsTestingAdapter searchParams="?keyword=dental" hasMemory onUrlUpdate={onUrlUpdate}>
        <QueryClientProvider client={queryClient}>
          <TenantLifecycleScreen />
        </QueryClientProvider>
      </NuqsTestingAdapter>
    );

    expect(searchInput).toHaveValue('dental');

    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    expect(searchInput).toHaveValue('dental');
    expect(onUrlUpdate).not.toHaveBeenCalled();
  });
});
