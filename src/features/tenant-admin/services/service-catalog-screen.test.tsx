import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';

import { ServiceCatalogScreen } from './service-catalog-screen';

function renderWithProviders(ui: ReactNode, searchParams = '') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter searchParams={searchParams}>{ui}</NuqsTestingAdapter>
    </QueryClientProvider>
  );
}

describe('ServiceCatalogScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const sampleListResponse = {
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
      size: 20,
      totalElements: 1,
      totalPages: 1,
      clamped: false,
    },
  };

  it('renders services, shows duration-edit warning on edit, and handles SYS_002 field binding', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/services?') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(sampleListResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/services/svc-1' && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({
            success: false,
            errorCode: 'SYS_002',
            message: 'Dữ liệu gửi lên không hợp lệ.',
            data: { serviceName: 'Tên dịch vụ bị trùng hoặc không hợp lệ.' },
          }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithProviders(<ServiceCatalogScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByText('SVC-001')).toBeInTheDocument();
    expect(screen.getByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.getByText('20 phút')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Chỉnh sửa Khám tổng quát' }));

    const durationInput = screen.getByLabelText('Thời lượng chuẩn (phút)');
    await user.clear(durationInput);
    await user.type(durationInput, '30');

    expect(
      screen.getByText('Thay đổi thời lượng chuẩn không cập nhật các khung giờ đã tạo.')
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    expect(await screen.findByText('Tên dịch vụ bị trùng hoặc không hợp lệ.')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/tenant/services/svc-1',
      expect.objectContaining({ method: 'PUT' })
    );
  });

  it('exposes soft delete only and surfaces 409 SVC_004 conflict message cleanly without raw codes', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/services?') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(sampleListResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/services/svc-1' && init?.method === 'DELETE') {
        return new Response(
          JSON.stringify({
            success: false,
            errorCode: 'SVC_004',
            message:
              'Không thể ngừng hoạt động dịch vụ vì vẫn còn 3 lịch hẹn hoặc phiếu chờ đang hoạt động.',
          }),
          { status: 409, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithProviders(<ServiceCatalogScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByText('Khám tổng quát')).toBeInTheDocument();
    expect(screen.queryByText(/xóa vĩnh viễn/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ngừng hoạt động Khám tổng quát' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xác nhận ngừng hoạt động' }));

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(
        'Không thể ngừng hoạt động dịch vụ vì vẫn còn 3 lịch hẹn hoặc phiếu chờ đang hoạt động.'
      );
      expect(alert).not.toHaveTextContent('SVC_004');
    });
  });
});
