import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AdminConsoleLayout from './layout';

const mockRedirect = jest.fn((target: string) => {
  throw new Error(`NEXT_REDIRECT:${target}`);
});
const mockReplace = jest.fn();
const mockRefresh = jest.fn();
const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

jest.mock('next/navigation', () => ({
  redirect: (target: string) => mockRedirect(target),
  usePathname: () => '/admin',
  useRouter: () => ({
    refresh: mockRefresh,
    replace: mockReplace,
  }),
}));

function stubAdminSessionCookie(session: {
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

describe('/admin/(console) Platform Governance layout guard', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
    mockReplace.mockReset();
    mockRefresh.mockReset();
    jest.restoreAllMocks();
  });

  it('redirects unauthenticated visitors to /admin/login with expiry context', async () => {
    mockCookieGet.mockReturnValue(undefined);
    await expect(AdminConsoleLayout({ children: <div>child</div> })).rejects.toThrow(
      'NEXT_REDIRECT:/admin/login?reason=expired&next=%2Fadmin'
    );
    expect(mockRedirect).toHaveBeenCalledWith('/admin/login?reason=expired&next=%2Fadmin');
  });

  it('renders the Platform Governance shell for SUPERADMIN and signs out to /admin/login', async () => {
    const user = userEvent.setup();
    stubAdminSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });

    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/health')) {
        return new Response(JSON.stringify({ status: 'UP' }), { status: 200 });
      }
      if (url.includes('/api/admin/tenants')) {
        return new Response(
          JSON.stringify({ success: true, data: { totalElements: 3, items: [] } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const ui = await AdminConsoleLayout({ children: <div>Overview Slot</div> });
    render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);

    expect(screen.getByText('Quản trị viên nền tảng')).toBeInTheDocument();
    expect(screen.getByText('Toàn nền tảng')).toBeInTheDocument();
    expect(screen.getByText('Overview Slot')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tổng quan/ })).toHaveAttribute('href', '/admin');
    expect(screen.getByRole('link', { name: /Cơ sở/ })).toHaveAttribute('href', '/admin/tenants');
    expect(screen.getByRole('link', { name: /Hạn ngạch/ })).toHaveAttribute(
      'href',
      '/admin/quotas'
    );

    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));
    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST' })
    );
    expect(mockReplace).toHaveBeenCalledWith('/admin/login');
  });

  it('blocks non-SUPERADMIN roles with PortalAccessDenied (platform theme)', async () => {
    stubAdminSessionCookie({
      userId: 'staff-1',
      email: 'staff@pk.vn',
      fullName: 'Nhân sự cơ sở',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await AdminConsoleLayout({ children: <div>Secret</div> });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant'
    );
  });

  it('shows Hạ tầng gián đoạn when /api/health returns 200 with data.status = DOWN', async () => {
    stubAdminSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });

    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/health')) {
        return new Response(JSON.stringify({ success: true, data: { status: 'DOWN' } }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({ success: true, data: { totalElements: 0, items: [] } }),
        {
          status: 200,
        }
      );
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const ui = await AdminConsoleLayout({ children: <div>Overview Slot</div> });
    render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);

    expect(await screen.findByText('Hạ tầng gián đoạn')).toBeInTheDocument();
  });
});
