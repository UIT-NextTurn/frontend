import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TenantAdminShell } from './tenant-admin-shell';

const mockUsePathname = jest.fn<string, []>();
const mockReplace = jest.fn();
const mockRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({
    replace: mockReplace,
    refresh: mockRefresh,
  }),
}));

describe('TenantAdminShell', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockUsePathname.mockReturnValue('/pk-alpha/tenant/services');
  });

  afterEach(() => {
    mockUsePathname.mockReset();
    mockReplace.mockReset();
    mockRefresh.mockReset();
    jest.restoreAllMocks();
  });

  it('renders the three canonical navigation groups, facility badge, and highlights the active route', () => {
    render(
      <TenantAdminShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Nguyễn Văn An"
        email="admin@pk-alpha.vn"
      >
        <div>Workspace content</div>
      </TenantAdminShell>
    );

    expect(screen.getByText('Vận hành trực tiếp')).toBeInTheDocument();
    expect(screen.getByText('Tài nguyên và lịch')).toBeInTheDocument();
    expect(screen.getByText('Tương tác và cấu hình')).toBeInTheDocument();

    expect(screen.getByText('Mã cơ sở')).toBeInTheDocument();
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Văn An')).toBeInTheDocument();
    expect(screen.getByText('admin@pk-alpha.vn')).toBeInTheDocument();

    const servicesLink = screen.getByRole('link', { name: 'Danh mục dịch vụ' });
    expect(servicesLink).toHaveAttribute('href', '/pk-alpha/tenant/services');
    expect(servicesLink).toHaveAttribute('aria-current', 'page');

    const overviewLink = screen.getByRole('link', { name: 'Tổng quan cơ sở' });
    expect(overviewLink).not.toHaveAttribute('aria-current');

    expect(screen.getByRole('link', { name: 'Nhân sự' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/staff'
    );
    expect(screen.getByRole('link', { name: 'Lịch ca làm việc' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/schedule'
    );
    expect(screen.getByRole('link', { name: 'Điểm tiếp đón' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/reception-points'
    );
    expect(screen.queryByRole('link', { name: 'Đánh giá trải nghiệm' })).not.toBeInTheDocument();
    expect(screen.getByText('Đánh giá trải nghiệm').closest('[aria-disabled="true"]')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Thông báo' })).not.toBeInTheDocument();
    expect(screen.getByText('Thông báo').closest('[aria-disabled="true"]')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Tích hợp Widget' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/widget'
    );
    expect(screen.getByRole('link', { name: 'Đăng nhập doanh nghiệp' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/sso'
    );
  });

  it('toggles rail collapse between 220px and 56px and persists state', async () => {
    const user = userEvent.setup();

    render(
      <TenantAdminShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Nguyễn Văn An"
        email="admin@pk-alpha.vn"
      >
        <div>Workspace content</div>
      </TenantAdminShell>
    );

    const rail = screen.getByLabelText('Điều hướng quản trị cơ sở');
    expect(rail).toHaveAttribute('data-collapsed', 'false');
    expect(rail.className).toContain('w-[220px]');

    const toggleButton = screen.getByRole('button', { name: 'Thu gọn thanh điều hướng' });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggleButton);

    expect(rail).toHaveAttribute('data-collapsed', 'true');
    expect(rail.className).toContain('w-[56px]');
    expect(window.localStorage.getItem('nt_tenant_admin_rail_collapsed')).toBe('true');

    const expandButton = screen.getByRole('button', { name: 'Mở rộng thanh điều hướng' });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(expandButton);
    expect(rail).toHaveAttribute('data-collapsed', 'false');
    expect(window.localStorage.getItem('nt_tenant_admin_rail_collapsed')).toBe('false');
  });

  it('still toggles rail collapse in memory when localStorage throws', async () => {
    const user = userEvent.setup();
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });

    render(
      <TenantAdminShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Nguyễn Văn An"
        email="admin@pk-alpha.vn"
      >
        <div>Workspace content</div>
      </TenantAdminShell>
    );

    const rail = screen.getByLabelText('Điều hướng quản trị cơ sở');
    expect(rail).toHaveAttribute('data-collapsed', 'false');

    await user.click(screen.getByRole('button', { name: 'Thu gọn thanh điều hướng' }));
    expect(rail).toHaveAttribute('data-collapsed', 'true');

    await user.click(screen.getByRole('button', { name: 'Mở rộng thanh điều hướng' }));
    expect(rail).toHaveAttribute('data-collapsed', 'false');
  });

  it('marks the overview link active only on exact match and signs out via LogoutButton', async () => {
    const user = userEvent.setup();
    mockUsePathname.mockReturnValue('/pk-alpha/tenant/');

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { redirectPath: '/login' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    render(
      <TenantAdminShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Nguyễn Văn An"
        email="admin@pk-alpha.vn"
      >
        <div>Overview</div>
      </TenantAdminShell>
    );

    expect(screen.getByRole('link', { name: 'Tổng quan cơ sở' })).toHaveAttribute(
      'aria-current',
      'page'
    );

    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/auth/logout',
        expect.objectContaining({ method: 'POST' })
      );
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
  });
});
