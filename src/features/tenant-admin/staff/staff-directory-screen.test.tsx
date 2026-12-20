import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ReactNode } from 'react';

import { StaffDirectoryScreen } from './staff-directory-screen';

function renderWithProviders(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NuqsTestingAdapter>{ui}</NuqsTestingAdapter>
    </QueryClientProvider>
  );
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
          role: 'SPECIALIST',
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
    expect(container.textContent).not.toContain('SPECIALIST');

    await user.click(screen.getByRole('button', { name: 'Chỉnh sửa Bác sĩ Lan' }));

    const dialog = screen.getByRole('dialog');
    const emailInput = within(dialog).getByLabelText('Email');
    expect(emailInput).toBeDisabled();

    await user.selectOptions(within(dialog).getByLabelText('Vai trò'), 'COUNTER');
    expect(
      screen.getByText(
        'Đổi vai trò không cập nhật quyền đăng nhập Keycloak. Liên hệ quản trị nền tảng nếu cần thu hồi quyền.'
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

    const checkbox = await screen.findByRole('checkbox');
    expect(checkbox).toBeChecked();

    await user.click(checkbox);
    await user.click(screen.getByRole('button', { name: 'Lưu phân công' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Vui lòng chọn ít nhất một dịch vụ đang hoạt động để phân công.'
      );
    });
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
});
