import { render, screen } from '@testing-library/react';

import AdminLoginPage from './page';

const mockRedirect = jest.fn((target: string) => {
  throw new Error(`NEXT_REDIRECT:${target}`);
});
const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

jest.mock('next/navigation', () => ({
  redirect: (target: string) => mockRedirect(target),
}));

function stubSessionCookie(session: {
  userId: string;
  email: string;
  fullName: string;
  primaryRole: 'SUPERADMIN' | 'TENANT_ADMIN' | 'COUNTER_STAFF';
  roles: string[];
  tenantCode: string | null;
}) {
  mockCookieGet.mockImplementation((name: string) => {
    if (name === 'nt_access_token') {
      return { name, value: 'active-jwt' };
    }
    if (name === 'nt_session_meta') {
      return { name, value: JSON.stringify(session) };
    }
    return undefined;
  });
}

describe('/admin/login Platform Governance entry pane', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
    jest.restoreAllMocks();
  });

  it('renders the focused Platform Governance pane with a Quản trị viên nền tảng-only notice and no Mã cơ sở field', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const ui = await AdminLoginPage({ searchParams: Promise.resolve({}) });
    const { container } = render(ui);

    expect(screen.getByRole('main').className).toContain('bg-nt-platform-rail');
    expect(container.querySelector('.bg-nt-platform-banner')).not.toBeNull();
    expect(screen.getAllByText('Quản trị viên nền tảng').length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(/Chỉ tài khoản Quản trị viên nền tảng được phép đăng nhập/i)
    ).toBeInTheDocument();

    const loginLink = screen.getByRole('link', { name: 'Đăng nhập' });
    expect(loginLink).toHaveAttribute('href', '/api/auth/superadmin/login');
    expect(loginLink.className).toContain('bg-nt-platform-accent');

    expect(screen.queryByLabelText(/Mã cơ sở/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Mã cơ sở/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Đổi mã cơ sở/i)).not.toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Đăng nhập tại cổng nhân sự' })).toHaveAttribute(
      'href',
      '/login'
    );

    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(container.textContent ?? '').not.toMatch(/keycloak/i);
  });

  it('renders a plain Vietnamese outage alert with a retry action on ?error=outage', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const ui = await AdminLoginPage({
      searchParams: Promise.resolve({ error: 'outage' }),
    });
    const { container } = render(ui);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Không thể khởi tạo phiên đăng nhập');
    expect(alert).toHaveTextContent('tạm thời gián đoạn');
    expect(alert).not.toHaveTextContent('Keycloak');
    expect(alert).not.toHaveTextContent(/AUTH_/);

    expect(screen.getByRole('link', { name: 'Thử lại' })).toHaveAttribute(
      'href',
      '/api/auth/superadmin/login'
    );
    expect(container.textContent ?? '').not.toMatch(/keycloak/i);
  });

  it('redirects an authenticated SUPERADMIN to /admin', async () => {
    stubSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });

    await expect(AdminLoginPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'NEXT_REDIRECT:/admin'
    );
    expect(mockRedirect).toHaveBeenCalledWith('/admin');
  });

  it.each([
    {
      primaryRole: 'TENANT_ADMIN' as const,
      tenantCode: 'pk-alpha',
      expectedHref: '/pk-alpha/tenant',
    },
    {
      primaryRole: 'COUNTER_STAFF' as const,
      tenantCode: 'pk-beta',
      expectedHref: '/pk-beta/counter',
    },
  ])(
    'denies authenticated $primaryRole at the platform entry and links back to $expectedHref',
    async ({ primaryRole, tenantCode, expectedHref }) => {
      stubSessionCookie({
        userId: 'staff-1',
        email: 'staff@pk.vn',
        fullName: 'Nhân sự cơ sở',
        primaryRole,
        roles: [primaryRole],
        tenantCode,
      });

      const ui = await AdminLoginPage({ searchParams: Promise.resolve({}) });
      render(ui);

      expect(mockRedirect).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
      expect(screen.getByRole('alert')).not.toHaveTextContent('403');
      expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
        'href',
        expectedHref
      );
      expect(screen.queryByText(/Mã cơ sở/i)).not.toBeInTheDocument();
    }
  );

  it('displays expiry alert, return destination notice, and forwards next on /admin/login?reason=expired&next=/admin/quotas', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const ui = await AdminLoginPage({
      searchParams: Promise.resolve({
        reason: 'expired',
        next: '/admin/quotas',
      }),
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Phiên làm việc đã hết hạn');
    expect(screen.getByText('Theo dõi hạn ngạch')).toBeInTheDocument();
    expect(screen.getByText('/admin/quotas')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute(
      'href',
      '/api/auth/superadmin/login?next=%2Fadmin%2Fquotas'
    );
  });

  it('renders admin login form with expired banner without redirecting when reason=expired is set alongside unexpired SUPERADMIN cookies', async () => {
    stubSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });

    const ui = await AdminLoginPage({
      searchParams: Promise.resolve({
        reason: 'expired',
        next: '/admin/tenants',
      }),
    });
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.getByTestId('admin-session-expired-banner')).toHaveTextContent(
      'Phiên làm việc đã hết hạn'
    );
    expect(screen.getByTestId('admin-return-route-notice')).toHaveTextContent('/admin/tenants');
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute(
      'href',
      '/api/auth/superadmin/login?next=%2Fadmin%2Ftenants'
    );
  });

  it('skips /api/auth/resume and PortalAccessDenied when reason=expired is set alongside refreshable or non-superadmin cookies', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_refresh_token') {
        return { name, value: 'stale-superadmin-rt' };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'sa-1',
            email: 'super@nextturn.vn',
            fullName: 'Quản trị nền tảng',
            primaryRole: 'SUPERADMIN',
            roles: ['SUPERADMIN'],
            tenantCode: null,
          }),
        };
      }
      return undefined;
    });

    const refreshUi = await AdminLoginPage({
      searchParams: Promise.resolve({
        reason: 'expired',
        next: '/admin/tenants',
      }),
    });
    const { unmount } = render(refreshUi);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.getByTestId('admin-session-expired-banner')).toBeInTheDocument();
    unmount();

    stubSessionCookie({
      userId: 'staff-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Quản trị cơ sở',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const staffUi = await AdminLoginPage({
      searchParams: Promise.resolve({
        reason: 'expired',
        next: '/admin/tenants',
      }),
    });
    render(staffUi);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.queryByText('Truy cập bị từ chối')).not.toBeInTheDocument();
    expect(screen.getByTestId('admin-session-expired-banner')).toBeInTheDocument();
  });

  it('skips auto-resume on ?error=outage even when a refreshable SUPERADMIN session is present', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_refresh_token') {
        return { name, value: 'preserved-superadmin-rt' };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'sa-1',
            email: 'super@nextturn.vn',
            fullName: 'Quản trị nền tảng',
            primaryRole: 'SUPERADMIN',
            roles: ['SUPERADMIN'],
            tenantCode: null,
          }),
        };
      }
      return undefined;
    });

    const ui = await AdminLoginPage({
      searchParams: Promise.resolve({
        error: 'outage',
        next: '/admin/quotas',
      }),
    });
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Không thể khởi tạo phiên đăng nhập');
    expect(screen.getByRole('link', { name: 'Thử lại' })).toHaveAttribute(
      'href',
      '/api/auth/superadmin/login?next=%2Fadmin%2Fquotas'
    );
    expect(
      screen.queryByRole('link', { name: 'Thử lại / Tiếp tục phiên' })
    ).not.toBeInTheDocument();
  });

  it('skips auto-resume and renders the outage alert with /api/auth/resume CTA when reason=unavailable and refresh cookie is present', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_refresh_token') {
        return { name, value: 'preserved-superadmin-rt' };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'sa-1',
            email: 'super@nextturn.vn',
            fullName: 'Quản trị nền tảng',
            primaryRole: 'SUPERADMIN',
            roles: ['SUPERADMIN'],
            tenantCode: null,
          }),
        };
      }
      return undefined;
    });

    const ui = await AdminLoginPage({
      searchParams: Promise.resolve({
        reason: 'unavailable',
        next: '/admin/quotas',
      }),
    });
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.queryByTestId('admin-session-expired-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('admin-session-unavailable-banner')).toHaveTextContent(
      'Dịch vụ xác thực tạm thời gián đoạn'
    );
    expect(screen.getByRole('link', { name: 'Thử lại / Tiếp tục phiên' })).toHaveAttribute(
      'href',
      '/api/auth/resume?next=%2Fadmin%2Fquotas'
    );
  });

  it('renders the outage alert without the /api/auth/resume CTA when reason=unavailable and refresh cookie is missing', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const ui = await AdminLoginPage({
      searchParams: Promise.resolve({
        reason: 'unavailable',
        next: '/admin/quotas',
      }),
    });
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.queryByTestId('admin-session-expired-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('admin-session-unavailable-banner')).toHaveTextContent(
      'Dịch vụ xác thực tạm thời gián đoạn'
    );
    expect(
      screen.queryByRole('link', { name: 'Thử lại / Tiếp tục phiên' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute(
      'href',
      '/api/auth/superadmin/login?next=%2Fadmin%2Fquotas'
    );
  });
});
