import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { LogoutButton, logoutNavigator } from './logout-button';

const mockReplace = jest.fn();
const mockRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
    refresh: mockRefresh,
  }),
}));

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('LogoutButton', () => {
  afterEach(() => {
    mockReplace.mockReset();
    mockRefresh.mockReset();
    jest.restoreAllMocks();
  });

  it('navigates to /admin/login when logout returns redirectPath /admin/login', async () => {
    const user = userEvent.setup();
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { redirectPath: '/admin/login' } })
      );

    render(<LogoutButton />);
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/admin/login');
    });
    expect(mockRefresh).toHaveBeenCalled();
  });

  it('falls back to allowedRedirectPath when redirectPath is omitted', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse({ success: true, data: {} }));

    render(<LogoutButton redirectTo="/admin/login" />);
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/admin/login');
    });
  });

  it('falls back to allowedRedirectPath when redirectPath is non-allowlisted', async () => {
    const user = userEvent.setup();
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { redirectPath: 'https://evil.example/phish' } })
      );

    render(<LogoutButton />);
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
  });

  it('ignores raw non-allowlisted redirectTo values', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse({ success: true, data: {} }));

    render(<LogoutButton redirectTo="https://evil.example/phish" />);
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
  });

  it('falls back to allowedRedirectPath on network error', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('network down'));

    render(<LogoutButton />);
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
  });

  it('ignores unsafe ssoLogoutUrl and uses the resolved server path', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { redirectPath: '/admin/login', ssoLogoutUrl: 'javascript:alert(1)' },
      })
    );

    render(<LogoutButton />);
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/admin/login');
    });
  });

  it('prefers a safe ssoLogoutUrl over redirectPath in the browser branch', async () => {
    const user = userEvent.setup();
    const ssoLogoutUrl =
      'https://idp.example.com/realms/nextturn/protocol/openid-connect/logout?client_id=nextturn';
    const assignSpy = jest.spyOn(logoutNavigator, 'assign').mockImplementation(() => {});
    const originalUserAgent = window.navigator.userAgent;

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0',
    });
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { redirectPath: '/admin/login', ssoLogoutUrl },
      })
    );

    try {
      render(<LogoutButton />);
      await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

      await waitFor(() => {
        expect(assignSpy).toHaveBeenCalledWith(ssoLogoutUrl);
      });
    } finally {
      Object.defineProperty(window.navigator, 'userAgent', {
        configurable: true,
        value: originalUserAgent,
      });
    }
  });

  it('uses the resolved server redirectPath in the browser branch when ssoLogoutUrl is absent', async () => {
    const user = userEvent.setup();
    const assignSpy = jest.spyOn(logoutNavigator, 'assign').mockImplementation(() => {});
    const originalUserAgent = window.navigator.userAgent;

    Object.defineProperty(window.navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0',
    });
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { redirectPath: '/admin/login' } })
      );

    try {
      render(<LogoutButton />);
      await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

      await waitFor(() => {
        expect(assignSpy).toHaveBeenCalledWith('/admin/login');
      });
    } finally {
      Object.defineProperty(window.navigator, 'userAgent', {
        configurable: true,
        value: originalUserAgent,
      });
    }
  });

  it('prefers a safe ssoLogoutUrl over redirectPath in the jsdom branch', async () => {
    const user = userEvent.setup();
    const ssoLogoutUrl =
      'https://idp.example.com/realms/nextturn/protocol/openid-connect/logout?client_id=nextturn';
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        success: true,
        data: { redirectPath: '/admin/login', ssoLogoutUrl },
      })
    );

    render(<LogoutButton />);
    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith(ssoLogoutUrl);
    });
  });
});
