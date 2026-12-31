import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { TenantSelectionForm } from '@/features/auth/tenant-selection-form';

import LoginPage from './page';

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

describe('/login Tenant Selection', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
    jest.restoreAllMocks();
  });

  it('renders semantic landmarks, Vietnamese copy, and 48px touch-target controls when session cookies are absent', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const ui = await LoginPage({});
    render(ui);

    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Đăng nhập nhân sự' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Nhập mã cơ sở để chuyển đến cổng đăng nhập dành cho Quản trị viên cơ sở và Nhân viên quầy.'
      )
    ).toBeInTheDocument();

    const input = screen.getByLabelText('Mã cơ sở');
    expect(input).toHaveAttribute('placeholder', 'pk-alpha');
    expect(input).toBeRequired();
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input.className).toContain('min-h-[48px]');

    expect(
      screen.getByText('Từ 3–30 ký tự gồm chữ thường không dấu, số và dấu gạch ngang (-).')
    ).toBeInTheDocument();

    const button = screen.getByRole('button', { name: 'Tiếp tục' });
    expect(button.className).toContain('min-h-[48px]');

    expect(
      screen.getByText('Quên mã cơ sở? Liên hệ Quản trị viên cơ sở hoặc bộ phận hỗ trợ nền tảng.')
    ).toBeInTheDocument();
  });

  it('renders the 420px Deep Pine orientation rail next to the Alabaster Mist form pane', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const ui = await LoginPage({});
    render(ui);

    const rail = screen.getByRole('complementary', { name: 'Cổng nhân sự NextTurn' });
    expect(rail.className).toContain('bg-nt-rail-tenant');
    expect(rail.className).toContain('w-full');
    expect(rail.className).toContain('lg:w-[420px]');
    expect(rail.className).toContain('lg:shrink-0');

    expect(screen.getByText('Dành cho nhân sự cơ sở')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Đăng nhập nhân sự' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
    expect(screen.getByText('Quản trị viên cơ sở')).toBeInTheDocument();
    expect(screen.getByText('Nhân viên quầy')).toBeInTheDocument();

    const registerLink = screen.getByRole('link', { name: 'Đăng ký cơ sở' });
    expect(registerLink).toHaveAttribute('href', '/register');
    expect(registerLink.className).toContain('min-h-[44px]');

    const adminLink = screen.getByRole('link', { name: 'Đăng nhập nền tảng' });
    expect(adminLink).toHaveAttribute('href', '/admin/login');
    expect(adminLink.className).toContain('min-h-[44px]');

    const formPane = screen.getByRole('region', { name: 'Khu vực xác minh' });
    expect(formPane.className).toContain('bg-nt-paper');
    expect(formPane.className).toContain('lg:min-h-screen');
    expect(screen.getByRole('main').className).toContain('lg:grid-cols-[420px_minmax(0,1fr)]');
  });

  it('renders no infrastructure health badge or probe on /login', async () => {
    mockCookieGet.mockReturnValue(undefined);
    const fetchSpy = jest.spyOn(global, 'fetch');

    render(await LoginPage({}));

    expect(screen.queryByText(/sức khỏe|health|trạng thái hệ thống/i)).toBeNull();
    expect(screen.queryByRole('link', { name: /health/i })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('blocks invalid tenantCode inline before calling BFF fetch', async () => {
    const user = userEvent.setup();
    const fetchSpy = jest.spyOn(global, 'fetch');

    render(<TenantSelectionForm />);

    const input = screen.getByLabelText('Mã cơ sở');
    const button = screen.getByRole('button', { name: 'Tiếp tục' });

    await user.type(input, 'PK_Alpha');
    await user.click(button);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('disables submit while verifying and redirects to validated Keycloak loginUrl on ACTIVE', async () => {
    const user = userEvent.setup();
    const onRedirect = jest.fn();

    let resolveResponse: ((value: Response) => void) | undefined;
    const pendingFetch = new Promise<Response>((resolve) => {
      resolveResponse = resolve;
    });
    const fetchSpy = jest.spyOn(global, 'fetch').mockReturnValueOnce(pendingFetch);

    render(<TenantSelectionForm onRedirect={onRedirect} />);

    const input = screen.getByLabelText('Mã cơ sở');
    await user.type(input, '  pk-alpha  ');
    await user.click(screen.getByRole('button', { name: 'Tiếp tục' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Đang xác minh/i })).toBeDisabled();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/tenant/verify',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ tenantCode: 'pk-alpha' }),
      })
    );

    resolveResponse?.(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            tenantId: 't-1',
            tenantCode: 'pk-alpha',
            tenantName: 'Phòng khám Alpha',
            status: 'ACTIVE',
            organisationId: 'org-1',
            loginUrl: 'https://sso.nextturn.local/auth/pk-alpha',
            allowedRoles: ['TENANT_ADMIN', 'COUNTER_STAFF'],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    await waitFor(() => {
      expect(onRedirect).toHaveBeenCalledWith('https://sso.nextturn.local/auth/pk-alpha');
    });
  });

  it.each([
    {
      tenantStatus: 'PENDING_APPROVAL',
      codeInput: 'pk-pending',
      expectedTitle: 'Cơ sở đang chờ phê duyệt',
      expectedSnippet: 'Quản trị viên nền tảng',
    },
    {
      tenantStatus: 'SUSPENDED',
      codeInput: 'pk-suspended',
      expectedTitle: 'Cơ sở đang tạm ngưng',
      expectedSnippet: 'tạm ngưng hoạt động',
    },
    {
      tenantStatus: 'REJECTED',
      codeInput: 'pk-rejected',
      expectedTitle: 'Đăng ký cơ sở không được phê duyệt',
      expectedSnippet: 'bị từ chối',
    },
    {
      tenantStatus: undefined,
      codeInput: 'pk-inactive',
      expectedTitle: 'Cơ sở chưa sẵn sàng đăng nhập',
      expectedSnippet: 'chưa ở trạng thái hoạt động',
    },
  ])(
    'renders distinct Vietnamese recovery alert for AUTH_004 ($tenantStatus) and preserves input',
    async ({ tenantStatus, codeInput, expectedTitle, expectedSnippet }) => {
      const user = userEvent.setup();
      jest.spyOn(global, 'fetch').mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'AUTH_004',
            message: 'Cơ sở hiện chưa sẵn sàng hoạt động.',
            ...(tenantStatus ? { tenantStatus } : {}),
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        )
      );

      render(<TenantSelectionForm />);

      const input = screen.getByLabelText('Mã cơ sở');
      await user.type(input, codeInput);
      await user.click(screen.getByRole('button', { name: 'Tiếp tục' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(expectedTitle);
      expect(alert).toHaveTextContent(expectedSnippet);
      expect(alert.textContent ?? '').not.toMatch(/[A-Z]{3,4}_\d{3}/);
      expect(alert.querySelector('svg')).not.toBeNull();
      expect(input).toHaveValue(codeInput);
      expect(screen.getByRole('button', { name: 'Tiếp tục' })).toBeEnabled();
    }
  );

  it('displays unknown-tenant guidance on 404 AUTH_003 and preserves input', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_003',
          message: 'Không tìm thấy cơ sở với mã đã nhập.',
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(<TenantSelectionForm />);

    const input = screen.getByLabelText('Mã cơ sở');
    await user.type(input, 'pk-missing');
    await user.click(screen.getByRole('button', { name: 'Tiếp tục' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Không tìm thấy cơ sở');
    expect(alert.textContent ?? '').not.toMatch(/[A-Z]{3,4}_\d{3}/);
    expect(input).toHaveValue('pk-missing');
    expect(screen.getByRole('button', { name: 'Tiếp tục' })).toBeEnabled();
  });

  it('maps 400 SYS_002 field error directly onto the tenantCode input', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          errorCode: 'SYS_002',
          message: 'Mã cơ sở không hợp lệ.',
          data: { tenantCode: 'Mã cơ sở không được máy chủ chấp nhận.' },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(<TenantSelectionForm />);

    const input = screen.getByLabelText('Mã cơ sở');
    await user.type(input, 'pk-alpha');
    await user.click(screen.getByRole('button', { name: 'Tiếp tục' }));

    const fieldError = await screen.findByRole('alert');
    expect(fieldError).toHaveTextContent('Mã cơ sở không được máy chủ chấp nhận.');
    expect(fieldError.textContent ?? '').not.toMatch(/[A-Z]{3,4}_\d{3}/);
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('renders retryable alert on 5xx/network failure and recovers when clicking Thử lại', async () => {
    const user = userEvent.setup();
    const onRedirect = jest.fn();

    jest
      .spyOn(global, 'fetch')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              tenantId: 't-1',
              tenantCode: 'pk-alpha',
              tenantName: 'Phòng khám Alpha',
              status: 'ACTIVE',
              organisationId: 'org-1',
              loginUrl: 'https://sso.nextturn.local/auth/pk-alpha',
              allowedRoles: ['TENANT_ADMIN'],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    render(<TenantSelectionForm onRedirect={onRedirect} />);

    await user.type(screen.getByLabelText('Mã cơ sở'), 'pk-alpha');
    await user.click(screen.getByRole('button', { name: 'Tiếp tục' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Không thể kết nối|thử lại/i);
    expect(alert.textContent ?? '').not.toMatch(/[A-Z]{3,4}_\d{3}/);

    const retryButton = screen.getByRole('button', { name: 'Thử lại' });
    expect(retryButton.className).toContain('min-h-[44px]');
    await user.click(retryButton);

    await waitFor(() => {
      expect(onRedirect).toHaveBeenCalledWith('https://sso.nextturn.local/auth/pk-alpha');
    });
  });

  it.each([
    {
      primaryRole: 'SUPERADMIN',
      tenantCode: null,
      expectedPath: '/admin',
    },
    {
      primaryRole: 'TENANT_ADMIN',
      tenantCode: 'pk-alpha',
      expectedPath: '/pk-alpha/tenant',
    },
    {
      primaryRole: 'COUNTER_STAFF',
      tenantCode: 'pk-alpha',
      expectedPath: '/pk-alpha/counter',
    },
  ])(
    'redirects authenticated $primaryRole visitor directly to $expectedPath',
    async ({ primaryRole, tenantCode, expectedPath }) => {
      mockCookieGet.mockImplementation((name: string) => {
        if (name === 'nt_access_token') {
          return { name, value: 'active-jwt' };
        }
        if (name === 'nt_session_meta') {
          return {
            name,
            value: JSON.stringify({
              userId: 'u-1',
              email: 'staff@nextturn.vn',
              fullName: 'Nhân sự NextTurn',
              primaryRole,
              roles: [primaryRole],
              tenantCode,
            }),
          };
        }
        return undefined;
      });

      await expect(LoginPage({})).rejects.toThrow(`NEXT_REDIRECT:${expectedPath}`);
      expect(mockRedirect).toHaveBeenCalledWith(expectedPath);
    }
  );

  it('bounces refresh-only sessions through /api/auth/resume instead of looping directly to the portal', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_refresh_token') {
        return { name, value: 'active-refresh-jwt' };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'u-2',
            email: 'counter@nextturn.vn',
            fullName: 'Nhân viên quầy',
            primaryRole: 'COUNTER_STAFF',
            roles: ['COUNTER_STAFF'],
            tenantCode: 'spa-a',
          }),
        };
      }
      return undefined;
    });

    await expect(LoginPage({})).rejects.toThrow(
      'NEXT_REDIRECT:/api/auth/resume?next=%2Fspa-a%2Fcounter'
    );
    expect(mockRedirect).toHaveBeenCalledWith('/api/auth/resume?next=%2Fspa-a%2Fcounter');
  });

  it('renders login form when access token JWT is expired and no refresh token exists', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ exp: 1 })).toString('base64url');
    const expiredJwt = `${header}.${payload}.sig`;

    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_access_token') {
        return { name, value: expiredJwt };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'u-3',
            email: 'admin@spa-a.com',
            fullName: 'admin@spa-a.com',
            primaryRole: 'TENANT_ADMIN',
            roles: ['TENANT_ADMIN'],
            tenantCode: 'spa-a',
          }),
        };
      }
      return undefined;
    });

    const ui = await LoginPage({});
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Đăng nhập nhân sự' })
    ).toBeInTheDocument();
  });

  it('displays expiry banner, return destination notice, prefills tenantCode, and forwards next on submit', async () => {
    const user = userEvent.setup();
    mockCookieGet.mockReturnValue(undefined);
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            authorizationUrl:
              'https://auth.nextturn.vn/realms/pk-alpha/protocol/openid-connect/auth',
            tenantCode: 'pk-alpha',
            tenantName: 'Phòng khám Alpha',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );

    const ui = await LoginPage({
      searchParams: Promise.resolve({
        reason: 'expired',
        tenantCode: 'pk-alpha',
        next: '/pk-alpha/counter/intake',
      }),
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Phiên làm việc đã hết hạn');
    expect(screen.getByText('Tiếp nhận tại quầy')).toBeInTheDocument();
    expect(screen.getByText('/pk-alpha/counter/intake')).toBeInTheDocument();

    const input = screen.getByLabelText('Mã cơ sở') as HTMLInputElement;
    expect(input.value).toBe('pk-alpha');

    await user.click(screen.getByRole('button', { name: 'Tiếp tục' }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/auth/tenant/verify',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ tenantCode: 'pk-alpha', next: '/pk-alpha/counter/intake' }),
        })
      );
    });
  });

  it('renders expired banner and login form without redirecting when reason=expired is set alongside unexpired session cookies', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_access_token') {
        return { name, value: 'locally-unexpired-revoked-jwt' };
      }
      if (name === 'nt_refresh_token') {
        return { name, value: 'revoked-refresh-jwt' };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'u-1',
            email: 'admin@pk-alpha.vn',
            fullName: 'Quản trị cơ sở',
            primaryRole: 'TENANT_ADMIN',
            roles: ['TENANT_ADMIN'],
            tenantCode: 'pk-alpha',
          }),
        };
      }
      return undefined;
    });

    const ui = await LoginPage({
      searchParams: Promise.resolve({
        reason: 'expired',
        tenantCode: 'pk-alpha',
        next: '/pk-alpha/tenant',
      }),
    });
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.getByTestId('session-expired-banner')).toHaveTextContent(
      'Phiên làm việc đã hết hạn'
    );
    expect(screen.getByText('/pk-alpha/tenant')).toBeInTheDocument();
    expect(screen.getByLabelText('Mã cơ sở')).toHaveValue('pk-alpha');
  });

  it('skips /api/auth/resume redirect when reason=expired is set alongside a refresh-only session', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_refresh_token') {
        return { name, value: 'stale-refresh-jwt' };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'u-2',
            email: 'counter@spa-a.vn',
            fullName: 'Nhân viên quầy',
            primaryRole: 'COUNTER_STAFF',
            roles: ['COUNTER_STAFF'],
            tenantCode: 'spa-a',
          }),
        };
      }
      return undefined;
    });

    const ui = await LoginPage({
      searchParams: Promise.resolve({
        reason: 'expired',
        tenantCode: 'spa-a',
        next: '/spa-a/counter',
      }),
    });
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.getByTestId('session-expired-banner')).toHaveTextContent(
      'Phiên làm việc đã hết hạn'
    );
  });

  it('skips auto-resume and renders the outage alert with /api/auth/resume CTA when reason=unavailable and refresh cookie is present', async () => {
    mockCookieGet.mockImplementation((name: string) => {
      if (name === 'nt_refresh_token') {
        return { name, value: 'preserved-refresh-jwt' };
      }
      if (name === 'nt_session_meta') {
        return {
          name,
          value: JSON.stringify({
            userId: 'u-2',
            email: 'counter@pk-alpha.vn',
            fullName: 'Nhân viên quầy',
            primaryRole: 'COUNTER_STAFF',
            roles: ['COUNTER_STAFF'],
            tenantCode: 'pk-alpha',
          }),
        };
      }
      return undefined;
    });

    const ui = await LoginPage({
      searchParams: Promise.resolve({
        reason: 'unavailable',
        tenantCode: 'pk-alpha',
        next: '/pk-alpha/counter/intake',
      }),
    });
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.queryByTestId('session-expired-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('session-unavailable-banner')).toHaveTextContent(
      'Dịch vụ xác thực tạm thời gián đoạn'
    );
    expect(screen.getByRole('link', { name: 'Thử lại / Tiếp tục phiên' })).toHaveAttribute(
      'href',
      '/api/auth/resume?next=%2Fpk-alpha%2Fcounter%2Fintake'
    );
  });

  it('renders the outage alert without the /api/auth/resume CTA when reason=unavailable and refresh cookie is missing', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const ui = await LoginPage({
      searchParams: Promise.resolve({
        reason: 'unavailable',
        tenantCode: 'pk-alpha',
        next: '/pk-alpha/counter/intake',
      }),
    });
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.queryByTestId('session-expired-banner')).not.toBeInTheDocument();
    expect(screen.getByTestId('session-unavailable-banner')).toHaveTextContent(
      'Dịch vụ xác thực tạm thời gián đoạn'
    );
    expect(
      screen.queryByRole('link', { name: 'Thử lại / Tiếp tục phiên' })
    ).not.toBeInTheDocument();
  });
});
