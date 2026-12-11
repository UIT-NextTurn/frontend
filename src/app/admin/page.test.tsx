import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AdminPage from './page';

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

describe('/admin Platform Administrator guard', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
    mockReplace.mockReset();
    mockRefresh.mockReset();
    jest.restoreAllMocks();
  });

  it('redirects unauthenticated visitors to the platform entry pane without calling the backend', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const fetchSpy = jest.spyOn(global, 'fetch');

    await expect(AdminPage()).rejects.toThrow('NEXT_REDIRECT:/admin/login');

    expect(mockRedirect).toHaveBeenCalledWith('/admin/login');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('renders the authenticated Platform Administrator placeholder and signs out to /admin/login', async () => {
    const user = userEvent.setup();
    stubAdminSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });

    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const ui = await AdminPage();
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.getByText('Quản trị viên nền tảng')).toBeInTheDocument();
    expect(screen.getByText('Quản trị nền tảng')).toBeInTheDocument();
    expect(screen.getByText('super@nextturn.vn')).toBeInTheDocument();
    expect(screen.queryByText(/Mã cơ sở/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST' })
    );
    expect(mockReplace).toHaveBeenCalledWith('/admin/login');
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
    'blocks authenticated $primaryRole on /admin and links to $expectedHref without raw 403 copy',
    async ({ primaryRole, tenantCode, expectedHref }) => {
      stubAdminSessionCookie({
        userId: 'staff-1',
        email: 'staff@pk.vn',
        fullName: 'Nhân sự cơ sở',
        primaryRole,
        roles: [primaryRole],
        tenantCode,
      });
      const fetchSpy = jest.spyOn(global, 'fetch');

      const ui = await AdminPage();
      render(ui);

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(mockRedirect).not.toHaveBeenCalled();
      expect(screen.getByRole('main').className).toContain('bg-nt-platform-rail');
      expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
      expect(screen.getByRole('alert')).not.toHaveTextContent('403');
      expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
        'href',
        expectedHref
      );
      expect(screen.queryByText(/Mã cơ sở/i)).not.toBeInTheDocument();
    }
  );
});
