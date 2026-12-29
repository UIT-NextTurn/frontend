import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';

import { tenantAdminQueryKeys } from '@/features/tenant-admin/tenant-admin-query-keys';

import { StaffDirectoryScreen } from './staff-directory-screen';

function renderWithProviders(
  ui: ReactNode,
  searchParams = '',
  onUrlUpdate?: (event: { queryString: string }) => void,
  queryClient?: QueryClient
) {
  const client =
    queryClient ??
    new QueryClient({
      defaultOptions: { queries: { retry: false } },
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

describe('StaffDirectoryScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const sampleStaffResponse = {
    success: true,
    data: {
      items: [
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
      ],
      page: 1,
      size: 20,
      totalElements: 1,
      totalPages: 1,
      clamped: false,
    },
  };

  it('renders canonical role labels (Điểm phục vụ with no-login caption), read-only edit email, and role-change Keycloak notice', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify(sampleStaffResponse), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const { container } = renderWithProviders(<StaffDirectoryScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.getAllByText('Điểm phục vụ').length).toBeGreaterThan(0);
    expect(screen.getByText('Danh sách phân ca — không đăng nhập nền tảng')).toBeInTheDocument();
    expect(container.textContent).not.toContain('SERVICE_POINT');

    await user.click(screen.getByRole('button', { name: 'Chỉnh sửa Bác sĩ Lan' }));

    const dialog = screen.getByRole('dialog');
    const emailInput = within(dialog).getByLabelText('Email');
    expect(emailInput).toBeDisabled();

    await user.selectOptions(within(dialog).getByLabelText('Vai trò'), 'COUNTER');
    expect(
      screen.getByText(
        'Đổi vai trò không tự động cập nhật quyền đăng nhập tài khoản. Liên hệ Quản trị viên nền tảng nếu cần thu hồi quyền.'
      )
    ).toBeInTheDocument();
  });

  it('blocks empty service assignment in Phân công dịch vụ drawer and loads ACTIVE services', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaffResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?status=ACTIVE')) {
        return new Response(
          JSON.stringify({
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
              size: 100,
              totalElements: 1,
              totalPages: 1,
              clamped: false,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithProviders(<StaffDirectoryScreen tenantSlug="pk-alpha" />);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Phân công dịch vụ cho Bác sĩ Lan' }));

    const dialog = await screen.findByRole('dialog', { name: 'Phân công dịch vụ' });
    const serviceGroup = await within(dialog).findByRole('group', {
      name: 'Dịch vụ đang hoạt động',
    });
    expect(serviceGroup.tagName).toBe('FIELDSET');
    expect(serviceGroup).not.toHaveAttribute('aria-describedby');

    const checkbox = within(serviceGroup).getByRole('checkbox', { name: /Khám tổng quát/i });
    expect(checkbox).toBeChecked();

    await user.click(checkbox);
    await user.click(screen.getByRole('button', { name: 'Lưu phân công' }));

    await waitFor(() => {
      const errorAlert = within(dialog).getByRole('alert');
      expect(errorAlert).toHaveTextContent(
        'Vui lòng chọn ít nhất một dịch vụ đang hoạt động để phân công.'
      );
      expect(errorAlert.id).toBeTruthy();
      expect(serviceGroup).toHaveAttribute('aria-describedby', errorAlert.id);
    });

    // Re-checking a service clears the validation error and removes aria-describedby.
    await user.click(checkbox);
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(serviceGroup).not.toHaveAttribute('aria-describedby');
  });

  it('excludes previously assigned INACTIVE services when saving Phân công dịch vụ', async () => {
    const user = userEvent.setup();
    const staffWithInactiveService = {
      ...sampleStaffResponse,
      data: {
        ...sampleStaffResponse.data,
        items: [
          {
            ...sampleStaffResponse.data.items[0],
            assignedServices: [
              ...sampleStaffResponse.data.items[0].assignedServices,
              {
                id: 'svc-inactive',
                serviceCode: 'SVC-OLD',
                serviceName: 'Dịch vụ cũ đã ngưng',
                standardDuration: 15,
                price: 100000,
                status: 'INACTIVE',
              },
            ],
          },
        ],
      },
    };

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(staffWithInactiveService), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?status=ACTIVE')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [sampleStaffResponse.data.items[0].assignedServices[0]],
              page: 1,
              size: 100,
              totalElements: 1,
              totalPages: 1,
              clamped: false,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === '/api/tenant/staff/stf-1/services' && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({ success: true, data: sampleStaffResponse.data.items[0] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithProviders(<StaffDirectoryScreen tenantSlug="pk-alpha" />);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Phân công dịch vụ cho Bác sĩ Lan' }));
    await screen.findByRole('checkbox');
    await user.click(screen.getByRole('button', { name: 'Lưu phân công' }));

    await waitFor(() => {
      const putCall = fetchSpy.mock.calls.find(
        ([url, init]) =>
          String(url) === '/api/tenant/staff/stf-1/services' && init?.method === 'PUT'
      );
      expect(putCall).toBeDefined();
      expect(JSON.parse(String(putCall?.[1]?.body))).toEqual({ serviceIds: ['svc-1'] });
    });
  });

  it('normalizes invalid raw sort, dir, page, and size URL params via replace and fetches sanitized defaults', async () => {
    const requestedUrls: string[] = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify(sampleStaffResponse), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const onUrlUpdate = jest.fn();
    renderWithProviders(
      <StaffDirectoryScreen tenantSlug="pk-alpha" />,
      '?sort=badStaff&dir=sideways&page=0&size=15&role=SERVICE_POINT',
      onUrlUpdate
    );

    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();
    await waitFor(() => {
      expect(onUrlUpdate).toHaveBeenCalled();
    });
    const lastUpdate = onUrlUpdate.mock.calls.at(-1)?.[0] as {
      queryString: string;
      options?: { history?: string; shallow?: boolean };
    };
    expect(lastUpdate.queryString).toBe('?role=SERVICE_POINT');
    expect(lastUpdate.options).toEqual(
      expect.objectContaining({ history: 'replace', shallow: true })
    );

    expect(requestedUrls.length).toBeGreaterThan(0);
    expect(requestedUrls[0]).toContain('page=1');
    expect(requestedUrls[0]).toContain('size=20');
    expect(requestedUrls[0]).toContain('sort=staffCode');
    expect(requestedUrls[0]).toContain('dir=asc');
    expect(requestedUrls[0]).not.toContain('badStaff');
    expect(requestedUrls[0]).not.toContain('sideways');
    expect(requestedUrls[0]).not.toContain('size=15');
  });

  it('renders a direct link to services in Phân công dịch vụ drawer when zero active services exist', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaffResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?status=ACTIVE')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [],
              page: 1,
              size: 100,
              totalElements: 0,
              totalPages: 0,
              clamped: false,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithProviders(<StaffDirectoryScreen tenantSlug="pk-alpha" />);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Phân công dịch vụ cho Bác sĩ Lan' }));

    const dialog = await screen.findByRole('dialog', { name: 'Phân công dịch vụ' });
    expect(
      await within(dialog).findByText('Chưa có dịch vụ nào ở trạng thái hoạt động để phân công.')
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Tạo dịch vụ hoạt động' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/services'
    );
  });

  it('tracks set-diff dirty state for selectedServiceIds and prompts before discarding changes', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaffResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?status=ACTIVE')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [
                {
                  id: 'svc-1',
                  serviceCode: 'SVC-01',
                  serviceName: 'Khám tổng quát',
                  standardDuration: 30,
                  price: 200000,
                  status: 'ACTIVE',
                },
                {
                  id: 'svc-2',
                  serviceCode: 'SVC-02',
                  serviceName: 'Siêu âm tim',
                  standardDuration: 20,
                  price: 300000,
                  status: 'ACTIVE',
                },
              ],
              page: 1,
              size: 100,
              totalElements: 2,
              totalPages: 1,
              clamped: false,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithProviders(<StaffDirectoryScreen tenantSlug="pk-alpha" />);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Phân công dịch vụ cho Bác sĩ Lan' }));
    const dialog = await screen.findByRole('dialog', { name: 'Phân công dịch vụ' });
    const svc2Checkbox = await within(dialog).findByRole('checkbox', { name: /Siêu âm tim/i });

    // Toggling a checkbox marks the drawer dirty and opens ConfirmDialog on Cancel.
    await user.click(svc2Checkbox);
    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Bỏ các thay đổi chưa lưu?');

    // Canceling discard keeps the drawer open with the checkbox still checked.
    await user.click(screen.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(svc2Checkbox).toBeChecked();

    // Toggling the checkbox back restores the original set so Cancel closes immediately.
    await user.click(svc2Checkbox);
    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Phân công dịch vụ' })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('shows error alert, hides empty-service CTA, disables save on activeServicesQuery failure, and recovers on retry', async () => {
    const user = userEvent.setup();
    let activeServicesRequests = 0;
    const retryResolver: { current: ((response: Response) => void) | null } = { current: null };

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?')) {
        return new Response(JSON.stringify(sampleStaffResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?status=ACTIVE')) {
        activeServicesRequests += 1;
        if (activeServicesRequests === 1) {
          return new Response(JSON.stringify({ success: false }), {
            status: 500,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Promise<Response>((resolve) => {
          retryResolver.current = resolve;
        });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithProviders(<StaffDirectoryScreen tenantSlug="pk-alpha" />);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Phân công dịch vụ cho Bác sĩ Lan' }));
    const dialog = await screen.findByRole('dialog', { name: 'Phân công dịch vụ' });

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(
      'Không thể tải danh sách dịch vụ đang hoạt động. Vui lòng thử lại.'
    );
    expect(
      within(dialog).queryByRole('link', { name: 'Tạo dịch vụ hoạt động' })
    ).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Lưu phân công' })).toBeDisabled();

    // Retry refetches active services and shows loading skeleton with save still disabled.
    await user.click(within(dialog).getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(within(dialog).getByRole('status')).toHaveTextContent(
        'Đang tải danh sách dịch vụ đang hoạt động…'
      );
    });
    expect(within(dialog).getByRole('button', { name: 'Lưu phân công' })).toBeDisabled();
    expect(activeServicesRequests).toBe(2);

    retryResolver.current?.(
      new Response(
        JSON.stringify({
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
            size: 100,
            totalElements: 1,
            totalPages: 1,
            clamped: false,
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    expect(
      await within(dialog).findByRole('checkbox', { name: /Khám tổng quát/i })
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Lưu phân công' })).toBeEnabled();
  });

  it('opens soft-delete confirmation modal with updated copy and sends DELETE request on confirm', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(sampleStaffResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === '/api/tenant/staff/stf-1' && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    renderWithProviders(<StaffDirectoryScreen tenantSlug="pk-alpha" />);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(screen.queryByText(/xóa vĩnh viễn/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xóa Bác sĩ Lan' }));
    const confirmDialog = screen.getByRole('alertdialog');
    expect(confirmDialog).toHaveTextContent('Xóa nhân sự');
    expect(confirmDialog).toHaveTextContent(
      'Hồ sơ nhân sự hoặc điểm phục vụ "Bác sĩ Lan" sẽ bị ẩn khỏi tất cả danh sách và bộ lọc (bao gồm cả bộ lọc Ngừng hoạt động), trong khi lịch sử phục vụ vẫn được lưu giữ.'
    );
    expect(confirmDialog).not.toHaveTextContent(/xóa vĩnh viễn/i);

    await user.click(within(confirmDialog).getByRole('button', { name: 'Xác nhận xóa' }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/tenant/staff/stf-1',
        expect.objectContaining({ method: 'DELETE' })
      );
    });
  });

  it('renders QueryErrorBanner with inline retry on staff fetch failure and recovers', async () => {
    const user = userEvent.setup();
    let attempts = 0;

    jest.spyOn(global, 'fetch').mockImplementation(async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response(
          JSON.stringify({ success: false, message: 'Không thể tải danh sách nhân sự.' }),
          { status: 500, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify(sampleStaffResponse), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    renderWithProviders(<StaffDirectoryScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể tải danh sách nhân sự.');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it('invalidates all dependent tenant staff and service point caches on save, assign, and delete', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.startsWith('/api/tenant/staff?') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify(sampleStaffResponse), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.startsWith('/api/tenant/services?status=ACTIVE')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              items: [sampleStaffResponse.data.items[0].assignedServices[0]],
              page: 1,
              size: 100,
              totalElements: 1,
              totalPages: 1,
              clamped: false,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === '/api/tenant/staff/stf-1' && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({ success: true, data: sampleStaffResponse.data.items[0] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === '/api/tenant/staff/stf-1/services' && init?.method === 'PUT') {
        return new Response(
          JSON.stringify({ success: true, data: sampleStaffResponse.data.items[0] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === '/api/tenant/staff/stf-1' && init?.method === 'DELETE') {
        return new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    const dependentKeys = [
      tenantAdminQueryKeys.servicePointsForSchedule('pk-alpha'),
      tenantAdminQueryKeys.analyticsStaffOptions('pk-alpha'),
      tenantAdminQueryKeys.feedbackProviderOptions('pk-alpha'),
    ];
    const otherTenantKeys = [
      tenantAdminQueryKeys.servicePointsForSchedule('pk-beta'),
      tenantAdminQueryKeys.analyticsStaffOptions('pk-beta'),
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

    renderWithProviders(<StaffDirectoryScreen tenantSlug="pk-alpha" />, '', undefined, queryClient);
    expect(await screen.findByText('Bác sĩ Lan')).toBeInTheDocument();

    // 1. Save (edit) mutation invalidates staffPrefix.
    await user.click(screen.getByRole('button', { name: 'Chỉnh sửa Bác sĩ Lan' }));
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Chỉnh sửa nhân sự' })).not.toBeInTheDocument();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: tenantAdminQueryKeys.staffPrefix('pk-alpha'),
    });
    for (const key of dependentKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
    for (const key of otherTenantKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }

    // 2. Assign mutation invalidates staffPrefix.
    invalidateSpy.mockClear();
    seedCaches(queryClient);

    await user.click(screen.getByRole('button', { name: 'Phân công dịch vụ cho Bác sĩ Lan' }));
    await screen.findByRole('checkbox');
    await user.click(screen.getByRole('button', { name: 'Lưu phân công' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Phân công dịch vụ' })).not.toBeInTheDocument();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: tenantAdminQueryKeys.staffPrefix('pk-alpha'),
    });
    for (const key of dependentKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
    for (const key of otherTenantKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }

    // 3. Delete mutation invalidates staffPrefix.
    invalidateSpy.mockClear();
    seedCaches(queryClient);

    await user.click(screen.getByRole('button', { name: 'Xóa Bác sĩ Lan' }));
    const confirmDialog = screen.getByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xác nhận xóa' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: tenantAdminQueryKeys.staffPrefix('pk-alpha'),
    });
    for (const key of dependentKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
    for (const key of otherTenantKeys) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false);
    }
  });
});
