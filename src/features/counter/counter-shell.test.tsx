import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CounterShell } from './counter-shell';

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

describe('CounterShell', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockUsePathname.mockReturnValue('/pk-alpha/counter');
  });

  afterEach(() => {
    mockUsePathname.mockReset();
    mockReplace.mockReset();
    mockRefresh.mockReset();
    jest.restoreAllMocks();
  });

  it('renders the Deep Pine operational rail, facility badge, and three counter links', () => {
    render(
      <CounterShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Lê Minh"
        email="counter@pk-alpha.vn"
      >
        <div data-testid="counter-child">Console content</div>
      </CounterShell>
    );

    const rail = screen.getByLabelText('Điều hướng nhân viên quầy');
    expect(rail).toHaveAttribute('data-collapsed', 'false');
    expect(rail.className).toContain('w-[220px]');
    expect(rail.className).toContain('bg-nt-rail-tenant');
    expect(screen.getByText('Nhân viên quầy')).toBeInTheDocument();
    expect(screen.getByText('Mã cơ sở')).toBeInTheDocument();
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByText('Lê Minh')).toBeInTheDocument();
    expect(screen.getByText('counter@pk-alpha.vn')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Bảng điều phối' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter'
    );
    expect(screen.getByRole('link', { name: 'Bảng điều phối' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('link', { name: 'Tiếp nhận tại quầy' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter/intake'
    );
    expect(screen.getByRole('link', { name: 'Màn hình QR' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter/qr'
    );
    expect(screen.getByTestId('counter-child')).toHaveTextContent('Console content');
    expect(screen.queryByRole('link', { name: 'Tổng quan cơ sở' })).not.toBeInTheDocument();

    const logoutButton = screen.getByRole('button', { name: 'Đăng xuất' });
    expect(logoutButton.className).toContain('focus-visible:outline-2');
    expect(logoutButton.className).toContain('focus-visible:outline-offset-2');
    expect(logoutButton.className).toContain('focus-visible:outline-nt-focus-ring-inverse');
  });

  it('highlights intake and QR routes appropriately', () => {
    mockUsePathname.mockReturnValue('/pk-alpha/counter/intake');
    const { rerender } = render(
      <CounterShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Lê Minh"
        email="counter@pk-alpha.vn"
      >
        <div data-testid="counter-child">Intake</div>
      </CounterShell>
    );

    expect(screen.getByRole('link', { name: 'Tiếp nhận tại quầy' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(screen.getByRole('link', { name: 'Bảng điều phối' })).not.toHaveAttribute(
      'aria-current'
    );

    mockUsePathname.mockReturnValue('/pk-alpha/counter/qr');
    rerender(
      <CounterShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Lê Minh"
        email="counter@pk-alpha.vn"
      >
        <div data-testid="counter-child">QR</div>
      </CounterShell>
    );

    expect(screen.getByRole('link', { name: 'Màn hình QR' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  it('toggles the rail between 220px and 56px and persists the collapsed state', async () => {
    const user = userEvent.setup();
    render(
      <CounterShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Lê Minh"
        email="counter@pk-alpha.vn"
      >
        <div>Console content</div>
      </CounterShell>
    );

    const rail = screen.getByLabelText('Điều hướng nhân viên quầy');
    const toggleButton = screen.getByRole('button', { name: 'Thu gọn thanh điều hướng' });
    expect(toggleButton).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggleButton);

    expect(rail).toHaveAttribute('data-collapsed', 'true');
    expect(rail.className).toContain('w-[56px]');
    expect(window.localStorage.getItem('nt_counter_rail_collapsed:pk-alpha')).toBe('true');
    expect(screen.getByRole('button', { name: 'Mở rộng thanh điều hướng' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );

    await user.click(screen.getByRole('button', { name: 'Mở rộng thanh điều hướng' }));
    expect(rail).toHaveAttribute('data-collapsed', 'false');
    expect(window.localStorage.getItem('nt_counter_rail_collapsed:pk-alpha')).toBe('false');
  });

  it('scopes the collapsed rail preference to the Tenant code', async () => {
    const user = userEvent.setup();
    render(
      <CounterShell
        tenantSlug="pk-beta"
        tenantCode="pk-beta"
        fullName="Trần Văn B"
        email="counter@pk-beta.vn"
      >
        <div>Console content</div>
      </CounterShell>
    );

    await user.click(screen.getByRole('button', { name: 'Thu gọn thanh điều hướng' }));

    expect(window.localStorage.getItem('nt_counter_rail_collapsed:pk-beta')).toBe('true');
    expect(window.localStorage.getItem('nt_counter_rail_collapsed:pk-alpha')).toBeNull();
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
      <CounterShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Lê Minh"
        email="counter@pk-alpha.vn"
      >
        <div>Console content</div>
      </CounterShell>
    );

    const rail = screen.getByLabelText('Điều hướng nhân viên quầy');
    await user.click(screen.getByRole('button', { name: 'Thu gọn thanh điều hướng' }));
    expect(rail).toHaveAttribute('data-collapsed', 'true');
    await user.click(screen.getByRole('button', { name: 'Mở rộng thanh điều hướng' }));
    expect(rail).toHaveAttribute('data-collapsed', 'false');
  });

  it('signs out through LogoutButton', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: {} }), { status: 200 })
      );

    render(
      <CounterShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Lê Minh"
        email="counter@pk-alpha.vn"
      >
        <div>Console content</div>
      </CounterShell>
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

  it('displays Quản trị viên cơ sở and a return link to Tenant admin when primaryRole is TENANT_ADMIN', async () => {
    const user = userEvent.setup();
    render(
      <CounterShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Nguyễn Văn An"
        email="admin@pk-alpha.vn"
        primaryRole="TENANT_ADMIN"
      >
        <div>Console content</div>
      </CounterShell>
    );

    expect(screen.getByText('Quản trị viên cơ sở')).toBeInTheDocument();
    expect(screen.queryByText('Nhân viên quầy')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: 'Chuyển đổi cổng và bề mặt — Mã cơ sở pk-alpha',
      })
    );

    expect(screen.getByRole('link', { name: 'Quản trị cơ sở' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant'
    );
    expect(screen.getByRole('link', { name: 'Mở Màn hình sảnh trong tab mới' })).toHaveAttribute(
      'href',
      '/pk-alpha/display'
    );
  });

  it('hides Tenant admin switcher link for COUNTER_STAFF', async () => {
    const user = userEvent.setup();
    render(
      <CounterShell
        tenantSlug="pk-alpha"
        tenantCode="pk-alpha"
        fullName="Lê Minh"
        email="counter@pk-alpha.vn"
        primaryRole="COUNTER_STAFF"
      >
        <div>Console content</div>
      </CounterShell>
    );

    await user.click(
      screen.getByRole('button', {
        name: 'Chuyển đổi cổng và bề mặt — Mã cơ sở pk-alpha',
      })
    );

    expect(screen.queryByRole('link', { name: 'Quản trị cơ sở' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quầy phục vụ' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter'
    );
  });
});
