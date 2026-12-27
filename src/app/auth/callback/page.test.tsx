import { StrictMode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import AuthCallbackPage from './page';

const mockReplace = jest.fn();
let mockSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
  }),
  useSearchParams: () => mockSearchParams,
}));

interface SessionUser {
  userId: string;
  email: string;
  fullName: string;
  primaryRole: 'SUPERADMIN' | 'TENANT_ADMIN' | 'COUNTER_STAFF';
  roles: string[];
  tenantCode: string | null;
}

function buildSuccessPayload(user: SessionUser, redirectPath = '/legacy/ignored') {
  return JSON.stringify({
    success: true,
    data: {
      user,
      redirectPath,
    },
  });
}

function jsonResponse(payload: string, status = 200): Response {
  return new Response(payload, {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const tenantAdminUser: SessionUser = {
  userId: 'u-1',
  email: 'admin@pk-alpha.vn',
  fullName: 'Nguyễn Văn An',
  primaryRole: 'TENANT_ADMIN',
  roles: ['TENANT_ADMIN'],
  tenantCode: 'pk-alpha',
};

describe('/auth/callback OIDC exchange', () => {
  beforeEach(() => {
    mockReplace.mockReset();
    mockSearchParams = new URLSearchParams();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows a calm Civic Porcelain loading state, exchanges once under StrictMode, and routes by role over redirectPath', async () => {
    mockSearchParams = new URLSearchParams('code=oidc-code-123');

    let resolveFetch: ((response: Response) => void) | undefined;
    const pendingFetch = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    const fetchSpy = jest.spyOn(global, 'fetch').mockReturnValueOnce(pendingFetch);

    render(
      <StrictMode>
        <AuthCallbackPage />
      </StrictMode>
    );

    expect(screen.getByRole('main').className).toContain('bg-nt-paper');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Đang hoàn tất đăng nhập' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Đang xác thực phiên làm việc/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      '/api/auth/token',
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: 'oidc-code-123',
          redirectUri: `${window.location.origin}/auth/callback`,
        }),
      })
    );

    resolveFetch?.(jsonResponse(buildSuccessPayload(tenantAdminUser, '/tenant/dashboard')));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/pk-alpha/tenant');
    });
    expect(mockReplace).not.toHaveBeenCalledWith('/tenant/dashboard');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      user: {
        userId: 'u-cs',
        email: 'counter@pk-alpha.vn',
        fullName: 'Lê Minh',
        primaryRole: 'COUNTER_STAFF' as const,
        roles: ['COUNTER_STAFF'],
        tenantCode: 'pk-alpha',
      },
      redirectPath: '/staff/counter',
      expectedPath: '/pk-alpha/counter',
    },
    {
      user: {
        userId: 'u-sa',
        email: 'super@nextturn.vn',
        fullName: 'Quản trị nền tảng',
        primaryRole: 'SUPERADMIN' as const,
        roles: ['SUPERADMIN'],
        tenantCode: null,
      },
      redirectPath: '/pk-alpha/tenant',
      expectedPath: '/admin',
    },
  ])(
    'routes $user.primaryRole strictly by role and tenantCode to $expectedPath when redirectPath mismatches',
    async ({ user, redirectPath, expectedPath }) => {
      mockSearchParams = new URLSearchParams('code=role-code');
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(jsonResponse(buildSuccessPayload(user, redirectPath)));

      render(<AuthCallbackPage />);

      await waitFor(() => {
        expect(mockReplace).toHaveBeenCalledWith(expectedPath);
      });
      expect(mockReplace).not.toHaveBeenCalledWith(redirectPath);
    }
  );

  it('honors a validated deep redirectPath matching the authenticated role and tenantCode', async () => {
    mockSearchParams = new URLSearchParams('code=deep-route-code');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(buildSuccessPayload(tenantAdminUser, '/pk-alpha/tenant/schedule'))
      );

    render(<AuthCallbackPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/pk-alpha/tenant/schedule');
    });
  });

  it('ignores a protocol-relative redirectPath and still routes by role', async () => {
    mockSearchParams = new URLSearchParams('code=code-bad-redirect');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(buildSuccessPayload(tenantAdminUser, '//evil.example/steal'))
      );

    render(<AuthCallbackPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/pk-alpha/tenant');
    });
    expect(mockReplace).not.toHaveBeenCalledWith('//evil.example/steal');
  });

  it('rejects a success payload whose role lacks a usable tenantCode without navigating', async () => {
    mockSearchParams = new URLSearchParams('code=code-no-tenant');
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(
          buildSuccessPayload({ ...tenantAdminUser, tenantCode: null }, '/tenant/dashboard')
        )
      );

    render(<AuthCallbackPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không thể xác định cổng làm việc phù hợp cho tài khoản này.'
    );
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('renders plain Vietnamese recovery copy without raw codes when the BFF reports AUTH_012', async () => {
    mockSearchParams = new URLSearchParams('code=broken-code');

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_012',
          message: 'Thiếu thông tin cơ sở hoặc vai trò hợp lệ cho phiên đăng nhập.',
        }),
        502
      )
    );

    const { container } = render(<AuthCallbackPage />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Không thể xác định cổng làm việc');
    expect(alert).not.toHaveTextContent(/AUTH_/);
    expect(container.textContent ?? '').not.toMatch(/keycloak/i);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('offers a working retry after a network rejection and navigates once the retry succeeds', async () => {
    const user = userEvent.setup();
    mockSearchParams = new URLSearchParams('code=code-net');

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(jsonResponse(buildSuccessPayload(tenantAdminUser)));

    render(<AuthCallbackPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Không thể kết nối đến nền tảng xác thực. Vui lòng thử lại.'
    );
    expect(mockReplace).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/pk-alpha/tenant');
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('clears stale session via POST /api/auth/logout once on ?error=access_denied, suppresses raw payloads, and offers both entry portals', async () => {
    mockSearchParams = new URLSearchParams(
      'error=access_denied&error_description=%3Cscript%3Ealert(1)%3C%2Fscript%3E'
    );
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(jsonResponse(JSON.stringify({ success: true })));

    const { container } = render(
      <StrictMode>
        <AuthCallbackPage />
      </StrictMode>
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Bạn đã hủy đăng nhập');
    expect(alert).not.toHaveTextContent('Keycloak');
    expect(alert).not.toHaveTextContent('<script>');
    expect(container.querySelector('script')).toBeNull();

    expect(screen.getByRole('link', { name: 'Quay lại chọn cơ sở' })).toHaveAttribute(
      'href',
      '/login'
    );
    expect(screen.getByRole('link', { name: 'Đăng nhập Quản trị viên nền tảng' })).toHaveAttribute(
      'href',
      '/admin/login'
    );
    expect(mockReplace).not.toHaveBeenCalled();

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    expect(fetchSpy).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
    expect(fetchSpy).not.toHaveBeenCalledWith('/api/auth/token', expect.anything());
  });

  it('clears stale session and skips /api/auth/token on a generic OAuth error query param', async () => {
    mockSearchParams = new URLSearchParams('error=temporarily_unavailable');
    const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('Logout failed'));

    render(<AuthCallbackPage />);

    expect(screen.getByRole('alert')).toHaveTextContent('Đăng nhập chưa hoàn tất');
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    expect(fetchSpy).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
    expect(fetchSpy).not.toHaveBeenCalledWith('/api/auth/token', expect.anything());
  });

  it('clears stale session and skips /api/auth/token when ?code is missing', async () => {
    mockSearchParams = new URLSearchParams('');
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse(JSON.stringify({ success: true })));

    render(<AuthCallbackPage />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Thiếu mã xác thực');
    expect(screen.getByRole('link', { name: 'Quay lại chọn cơ sở' })).toHaveAttribute(
      'href',
      '/login'
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
    expect(fetchSpy).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
    expect(fetchSpy).not.toHaveBeenCalledWith('/api/auth/token', expect.anything());
  });

  it('clears the previous error and exchanges the new code when ?code changes while mounted', async () => {
    mockSearchParams = new URLSearchParams('code=stale-code');
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse(
          JSON.stringify({
            success: false,
            errorCode: 'AUTH_005',
            message: 'Authorization code already used (AUTH_005)',
          }),
          401
        )
      )
      .mockResolvedValueOnce(jsonResponse(buildSuccessPayload(tenantAdminUser)));

    const { rerender } = render(<AuthCallbackPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Mã xác thực đã hết hạn');
    expect(mockReplace).not.toHaveBeenCalled();

    mockSearchParams = new URLSearchParams('code=fresh-code');
    rerender(<AuthCallbackPage />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Đang hoàn tất đăng nhập' })
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/pk-alpha/tenant');
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      '/api/auth/token',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          code: 'fresh-code',
          redirectUri: `${window.location.origin}/auth/callback`,
        }),
      })
    );
  });

  it('shows portal-restriction recovery guidance when the BFF rejects a Customer with AUTH_010', async () => {
    mockSearchParams = new URLSearchParams('code=end-user-code');
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        JSON.stringify({
          success: false,
          errorCode: 'AUTH_010',
          message: 'END_USER is not permitted on staff portal',
        }),
        403
      )
    );

    render(<AuthCallbackPage />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Tài khoản không có quyền truy cập');
    expect(alert).toHaveTextContent(/Quản trị viên cơ sở/i);
    expect(alert).not.toHaveTextContent(/AUTH_/);
    expect(screen.getByRole('link', { name: 'Quay lại chọn cơ sở' })).toHaveAttribute(
      'href',
      '/login'
    );
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([
    {
      errorCode: 'AUTH_005',
      status: 401,
      backendMessage: 'Invalid or expired authorization code (AUTH_005)',
      expectedTitle: 'Mã xác thực đã hết hạn',
      retryable: false,
    },
    {
      errorCode: 'AUTH_011',
      status: 503,
      backendMessage: 'Dịch vụ đăng nhập Keycloak hiện tạm thời gián đoạn.',
      expectedTitle: 'Dịch vụ đăng nhập tạm gián đoạn',
      retryable: true,
    },
  ])(
    'surfaces plain recovery copy and the right actions for $errorCode',
    async ({ errorCode, status, backendMessage, expectedTitle, retryable }) => {
      mockSearchParams = new URLSearchParams('code=err-code');
      jest
        .spyOn(global, 'fetch')
        .mockResolvedValueOnce(
          jsonResponse(
            JSON.stringify({ success: false, errorCode, message: backendMessage }),
            status
          )
        );

      const { container } = render(<AuthCallbackPage />);

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(expectedTitle);
      expect(alert).not.toHaveTextContent('Keycloak');
      expect(alert).not.toHaveTextContent('AUTH_');
      expect(container.textContent ?? '').not.toMatch(/keycloak/i);
      expect(screen.getByRole('link', { name: 'Quay lại chọn cơ sở' })).toHaveAttribute(
        'href',
        '/login'
      );
      if (retryable) {
        expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
      } else {
        expect(screen.queryByRole('button', { name: 'Thử lại' })).not.toBeInTheDocument();
      }
      expect(mockReplace).not.toHaveBeenCalled();
    }
  );
});
