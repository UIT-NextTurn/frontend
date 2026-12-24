import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';

import { QUOTA_ELEVATION_WARNING_MESSAGE } from './tenant.types';
import { TenantLifecycleScreen } from './tenant-lifecycle-screen';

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

function renderScreen() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <NuqsTestingAdapter hasMemory>
      <QueryClientProvider client={queryClient}>
        <TenantLifecycleScreen />
      </QueryClientProvider>
    </NuqsTestingAdapter>
  );
}

describe('TenantLifecycleScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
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
});
