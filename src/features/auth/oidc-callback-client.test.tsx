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
});
