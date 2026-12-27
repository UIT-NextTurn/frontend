import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

import { LiveAnnouncerProvider } from '@/components/ui/live-announcer';

import { IdpSettingsScreen } from './idp-settings-screen';

function renderWithQuery(ui: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
}

describe('IdpSettingsScreen', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders unconfigured callout cleanly and validates OIDC discoveryUrl + masked clientSecret', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { configured: false, config: null } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    const { container } = renderWithQuery(<IdpSettingsScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByText('Chưa cấu hình nhà cung cấp danh tính')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    const secretInput = screen.getByLabelText('Khóa bí mật (Client Secret)');
    expect(secretInput).toHaveAttribute('type', 'password');

    await user.selectOptions(screen.getByLabelText('Nhà cung cấp danh tính'), 'OIDC');
    await user.type(screen.getByLabelText('Tên hiển thị trên nút đăng nhập'), 'OIDC Cơ sở');
    await user.type(screen.getByLabelText('Mã ứng dụng (Client ID)'), 'client-123');
    await user.type(secretInput, 'secret-xyz');
    await user.type(screen.getByLabelText('Tên miền email doanh nghiệp'), '@bad.vn');
    await user.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));

    expect(
      await screen.findByText(/Đường dẫn cấu hình \(Discovery URL\) là bắt buộc/i)
    ).toBeInTheDocument();
    expect(screen.getByText(/Không nhập ký tự @/i)).toBeInTheDocument();
    expect(container.textContent).not.toContain('Keycloak');
    expect(container.textContent).not.toContain('SSO provider');
  });

  it('renders configured summary card and handles ADMIN_007 error on delete confirmation', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      void input;
      if (!init?.method || init.method === 'GET') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              configured: true,
              config: {
                providerId: 'google',
                displayName: 'Google Phòng Khám',
                clientId: 'google-client-01',
                emailDomains: ['clinic.vn'],
                enabled: true,
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          success: false,
          errorCode: 'ADMIN_007',
          message:
            'Không thể đồng bộ cấu hình nhà cung cấp danh tính lúc này. Vui lòng kiểm tra lại thông tin kết nối và thử lại.',
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      );
    });

    renderWithQuery(<IdpSettingsScreen tenantSlug="pk-alpha" />);

    expect(await screen.findByText('Google Phòng Khám')).toBeInTheDocument();
    expect(screen.getByText('Google Workspace')).toBeInTheDocument();
    expect(screen.getByText('google-client-01')).toBeInTheDocument();
    expect(screen.getByText('clinic.vn')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Gỡ nhà cung cấp danh tính/i }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xác nhận gỡ cấu hình' }));

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Không thể đồng bộ cấu hình nhà cung cấp danh tính');
      expect(alert).not.toHaveTextContent('ADMIN_007');
    });
  });

  it('announces client validation summary via LiveAnnouncerProvider on invalid IdP submit without per-field role="alert"', async () => {
    const user = userEvent.setup();
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { configured: false, config: null } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );

    renderWithQuery(
      <LiveAnnouncerProvider>
        <IdpSettingsScreen tenantSlug="pk-alpha" />
      </LiveAnnouncerProvider>
    );

    await screen.findByText('Chưa cấu hình nhà cung cấp danh tính');
    const assertiveRegion = screen.getByRole('alert');
    expect(assertiveRegion).toHaveAttribute('data-live-announcer', 'assertive');

    await user.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));

    await waitFor(() => {
      expect(assertiveRegion.textContent).toMatch(/^Có \d+ lỗi cần kiểm tra: .+/);
    });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('region', { name: /Có \d+ lỗi cần kiểm tra/ })).toBeInTheDocument();
  });

  it('renders QueryErrorBanner with inline retry when loading IdP config fails and recovers', async () => {
    const user = userEvent.setup();
    let attempts = 0;

    jest.spyOn(global, 'fetch').mockImplementation(async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response(JSON.stringify({ success: false, message: 'Lỗi tải cấu hình IdP.' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ success: true, data: { configured: false, config: null } }),
        {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }
      );
    });

    renderWithQuery(<IdpSettingsScreen tenantSlug="pk-alpha" />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Lỗi tải cấu hình IdP.');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Chưa cấu hình nhà cung cấp danh tính')).toBeInTheDocument();
    expect(attempts).toBe(2);
  });
});
