import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { OidcCallbackClient } from '@/features/auth/oidc-callback-client';

const mockReplace = jest.fn();
let mockSearchParams = new URLSearchParams('code=auth-code-503');

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
  }),
  useSearchParams: () => mockSearchParams,
}));

describe('OidcCallbackClient', () => {
  beforeEach(() => {
    mockReplace.mockReset();
    mockSearchParams = new URLSearchParams('code=auth-code-503');
    window.sessionStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('offers a clean sign-out button on callback failure that clears session cookies and returns to /login', async () => {
    window.sessionStorage.setItem('stale-auth-key', 'stale');
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            errorCode: 'AUTH_011',
          }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: { redirectPath: '/login' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

    const user = userEvent.setup();
    render(<OidcCallbackClient />);

    expect(
      await screen.findByRole('heading', { name: 'Không thể hoàn tất đăng nhập' })
    ).toBeInTheDocument();

    const signOutButton = screen.getByRole('button', { name: 'Đăng xuất và xóa phiên' });
    await user.click(signOutButton);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' });
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
    expect(window.sessionStorage.length).toBe(0);
  });

  it('redirects to Keycloak ssoLogoutUrl when logout returns one so the IdP SSO session is cleared', async () => {
    const ssoLogoutUrl =
      'http://nextturn-dev:8180/realms/nextturn/protocol/openid-connect/logout?client_id=nextturn-backend&post_logout_redirect_uri=http%3A%2F%2Flocalhost%3A3000%2Flogin';
    const onExternalRedirect = jest.fn();

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ success: false, errorCode: 'AUTH_005' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ success: true, data: { redirectPath: '/login', ssoLogoutUrl } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const user = userEvent.setup();
    render(<OidcCallbackClient onExternalRedirect={onExternalRedirect} />);

    await screen.findByRole('heading', { name: 'Không thể hoàn tất đăng nhập' });
    await user.click(screen.getByRole('button', { name: 'Đăng xuất và xóa phiên' }));

    await waitFor(() => {
      expect(onExternalRedirect).toHaveBeenCalledWith(ssoLogoutUrl);
    });
    expect(mockReplace).not.toHaveBeenCalled();
  });
});
