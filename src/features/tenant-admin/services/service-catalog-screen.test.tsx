import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';

import { discoveryQueryKeys } from '@/features/discovery/use-service-discovery';
import { tenantAdminQueryKeys } from '@/features/tenant-admin/tenant-admin-query-keys';

import { ServiceCatalogScreen } from './service-catalog-screen';

function renderWithProviders(
  ui: ReactNode,
  searchParams = '',
  onUrlUpdate?: (event: { queryString: string }) => void,
  queryClient?: QueryClient
) {
  const client =
    queryClient ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

  return {
    queryClient: client,
    ...render(
      <QueryClientProvider client={client}>
        <NuqsTestingAdapter searchParams={searchParams} onUrlUpdate={onUrlUpdate}>
          {ui}
        </NuqsTestingAdapter>
      </QueryClientProvider>
    ),
  };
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

    await user.click(screen.getByRole('button', { name: 'Xóa Khám tổng quát' }));
    const confirmDialog = screen.getByRole('alertdialog');
    expect(confirmDialog).toHaveTextContent('Xóa dịch vụ');
    expect(confirmDialog).toHaveTextContent(
      'Dịch vụ "Khám tổng quát" sẽ bị ẩn khỏi tất cả danh sách và bộ lọc (bao gồm cả bộ lọc Ngừng hoạt động), trong khi dữ liệu lịch sử vẫn được lưu giữ.'
    );
    expect(confirmDialog).not.toHaveTextContent(/xóa vĩnh viễn/i);

    await user.click(screen.getByRole('button', { name: 'Xác nhận xóa' }));

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(
        'Không thể ngừng hoạt động dịch vụ vì vẫn còn 3 lịch hẹn hoặc phiếu chờ đang hoạt động.'
      );
      expect(alert).not.toHaveTextContent('SVC_004');
    });
  });

  it('normalizes invalid raw sort, dir, page, and size URL params via replace and fetches sanitized defaults', async () => {
    const requestedUrls: string[] = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify(sampleListResponse), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const onUrlUpdate = jest.fn();
    renderWithProviders(
      <ServiceCatalogScreen tenantSlug="pk-alpha" />,
      '?sort=badKey&dir=up&page=abc&size=999&status=ACTIVE',
      onUrlUpdate
    );

    expect(await screen.findByText('SVC-001')).toBeInTheDocument();
    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    const lastUpdate = onUrlUpdate.mock.calls.at(-1)?.[0] as {
      queryString: string;
      options?: { history?: string; shallow?: boolean };
    };
    expect(lastUpdate.queryString).toBe('?size=100&status=ACTIVE');
    expect(lastUpdate.options).toEqual(
      expect.objectContaining({ history: 'replace', shallow: true })
    );

    expect(requestedUrls.length).toBeGreaterThan(0);
    expect(requestedUrls[0]).toContain('page=1');
    expect(requestedUrls[0]).toContain('size=100');
    expect(requestedUrls[0]).toContain('sort=serviceCode');
    expect(requestedUrls[0]).toContain('dir=asc');
    expect(requestedUrls[0]).not.toContain('badKey');
    expect(requestedUrls[0]).not.toContain('dir=up');
    expect(requestedUrls[0]).not.toContain('page=abc');
  });

  it('renders an inline create CTA when the unfiltered service table is empty and opens the create drawer', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [],
            page: 1,
            size: 20,
            totalElements: 0,
            totalPages: 0,
            clamped: false,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    renderWithProviders(<ServiceCatalogScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByText('Chưa có dịch vụ nào được tạo.')).toBeInTheDocument();
    const inlineCreateBtn = screen.getByRole('button', { name: /Tạo dịch vụ đầu tiên/i });
    await user.click(inlineCreateBtn);

    expect(await screen.findByRole('dialog', { name: 'Thêm dịch vụ mới' })).toBeInTheDocument();
  });

  it('keeps filter reset copy and button distinct when search or status filters produce zero results', async () => {
    const user = userEvent.setup();
    const onUrlUpdate = jest.fn();
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [],
            page: 1,
            size: 20,
            totalElements: 0,
            totalPages: 0,
            clamped: false,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    renderWithProviders(
      <ServiceCatalogScreen tenantSlug="pk-alpha" />,
      '?keyword=khongtontai&status=ACTIVE',
      onUrlUpdate
    );

    expect(await screen.findByText('Không tìm thấy dịch vụ phù hợp.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tạo dịch vụ đầu tiên/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenCalled();
    });
  });

  it('renders QueryErrorBanner with inline retry on fetch failure and recovers', async () => {
    const user = userEvent.setup();
    let attempts = 0;

    jest.spyOn(global, 'fetch').mockImplementation(async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response(
          JSON.stringify({ success: false, message: 'Không thể tải danh mục dịch vụ.' }),
          { status: 500, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            items: [],
            page: 1,
            size: 20,
            totalElements: 0,
            totalPages: 0,
            clamped: false,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    renderWithProviders(<ServiceCatalogScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể tải danh mục dịch vụ.');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Chưa có dịch vụ nào được tạo.')).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it('invalidates all dependent tenant service caches and public discovery services on save and delete', async () => {
    const user = userEvent.setup();
    const createdService = {
      id: 'svc-2',
      serviceCode: 'SVC-002',
      serviceName: 'Khám mắt',
      standardDuration: 15,
      price: 120000,
      status: 'ACTIVE',
    };

    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/services?') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(sampleListResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/services' && init?.method === 'POST') {
        return new Response(JSON.stringify({ success: true, data: createdService }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/services/svc-1' && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    const dependentKeys = [
      tenantAdminQueryKeys.activeServicesForAssignment('pk-alpha'),
      tenantAdminQueryKeys.servicesForSchedule('pk-alpha'),
      tenantAdminQueryKeys.activeServicesForReception('pk-alpha'),
      tenantAdminQueryKeys.analyticsServiceOptions('pk-alpha'),
      tenantAdminQueryKeys.feedbackServiceOptions('pk-alpha'),
      discoveryQueryKeys.services('pk-alpha'),
    ];
    const otherTenantKeys = [
      tenantAdminQueryKeys.activeServicesForAssignment('pk-beta'),
      discoveryQueryKeys.services('pk-beta'),
    ];

    const seedCaches = (client: QueryClient) => {
      for (const key of [...dependentKeys, ...otherTenantKeys]) {
        client.setQueryData(key, []);
      }
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
    });
    seedCaches(queryClient);

    const invalidateSpy = jest.spyOn(queryClient, 'invalidateQueries');

    renderWithProviders(<ServiceCatalogScreen tenantSlug="pk-alpha" />, '', undefined, queryClient);
    expect(await screen.findByText('SVC-001')).toBeInTheDocument();

    // 1. Save (create) mutation invalidates servicesPrefix and discoveryQueryKeys.services.
    await user.click(screen.getByRole('button', { name: 'Thêm dịch vụ' }));
    await user.type(screen.getByLabelText('Tên dịch vụ'), 'Khám mắt');
    await user.click(screen.getByRole('button', { name: 'Tạo dịch vụ' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Thêm dịch vụ mới' })).not.toBeInTheDocument();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: tenantAdminQueryKeys.servicesPrefix('pk-alpha'),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: discoveryQueryKeys.services('pk-alpha'),
    });
    for (const key of dependentKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
    for (const key of otherTenantKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }

    // 2. Re-seed fresh caches and verify delete mutation invalidates them as well.
    invalidateSpy.mockClear();
    seedCaches(queryClient);

    await user.click(screen.getByRole('button', { name: 'Xóa Khám tổng quát' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận xóa' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: tenantAdminQueryKeys.servicesPrefix('pk-alpha'),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: discoveryQueryKeys.services('pk-alpha'),
    });
    for (const key of dependentKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
    for (const key of otherTenantKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }
  });
});
