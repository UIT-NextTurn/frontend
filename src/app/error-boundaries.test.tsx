import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useParams } from 'next/navigation';

import CounterError from '@/app/[tenantSlug]/counter/error';
import LobbyDisplayError from '@/app/[tenantSlug]/display/error';
import TenantError from '@/app/[tenantSlug]/error';
import TenantNotFound from '@/app/[tenantSlug]/not-found';
import TenantAdminError from '@/app/[tenantSlug]/tenant/error';
import WidgetError from '@/app/[tenantSlug]/widget/error';
import AdminConsoleError from '@/app/admin/(console)/error';
import AdminConsoleNotFound from '@/app/admin/(console)/not-found';
import RootError from '@/app/error';
import GlobalError from '@/app/global-error';
import RootNotFound from '@/app/not-found';

jest.mock('next/navigation', () => ({
  useParams: jest.fn(() => ({ tenantSlug: 'pk-alpha' })),
}));

const mockedUseParams = jest.mocked(useParams);

describe('App Router segmented error and 404 boundaries', () => {
  beforeEach(() => {
    mockedUseParams.mockReturnValue({ tenantSlug: 'pk-alpha' });
  });

  it('renders GlobalError with html lang="vi", retry callback, and home link', async () => {
    const user = userEvent.setup();
    const reset = jest.fn();
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      render(<GlobalError error={new Error('root-boom')} reset={reset} />);

      expect(document.documentElement).toHaveAttribute('lang', 'vi');
      expect(screen.getByText('Ứng dụng gặp sự cố ngoài ý muốn')).toBeInTheDocument();
      expect(screen.queryByText(/root-boom/)).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Thử lại' }));
      expect(reset).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it('renders RootError with Vietnamese copy, retry button, and home link', async () => {
    const user = userEvent.setup();
    const reset = jest.fn();

    render(<RootError error={new Error('page-boom')} reset={reset} />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(/page-boom/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('renders RootNotFound with Vietnamese copy and home link', () => {
    render(<RootNotFound />);

    expect(screen.getByRole('heading', { name: 'Không tìm thấy trang' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');
  });

  it('renders TenantError in Customer mode linking back to /[tenantSlug]', async () => {
    const user = userEvent.setup();
    const reset = jest.fn();

    const { container } = render(<TenantError error={new Error('tenant-boom')} reset={reset} />);

    expect(container.querySelector('[data-recovery-mode="customer"]')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang cơ sở' })).toHaveAttribute(
      'href',
      '/pk-alpha'
    );

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('renders TenantNotFound in Customer mode linking back to /[tenantSlug] and /', () => {
    const { container } = render(<TenantNotFound />);

    expect(container.querySelector('[data-recovery-mode="customer"]')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang cơ sở' })).toHaveAttribute(
      'href',
      '/pk-alpha'
    );
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');
  });

  it('renders CounterError as standalone operational main landmark with h1 heading, retry, and counter link', async () => {
    const user = userEvent.setup();
    const reset = jest.fn();

    const { container } = render(<CounterError error={new Error('counter-boom')} reset={reset} />);

    expect(container.querySelector('main[data-recovery-mode="operational"]')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Màn hình quầy tạm gián đoạn' })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về bảng điều phối quầy' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter'
    );

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('renders TenantAdminError inside TenantAdminShell with operational retry and tenant admin link', async () => {
    const user = userEvent.setup();
    const reset = jest.fn();

    const { container } = render(
      <TenantAdminError error={new Error('admin-boom')} reset={reset} />
    );

    expect(
      container.querySelector('section[data-recovery-mode="operational"]')
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về tổng quan cơ sở' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant'
    );

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('renders LobbyDisplayError in Lobby TV mode with auto-retry notice', () => {
    const reset = jest.fn();

    const { container } = render(<LobbyDisplayError error={new Error('tv-boom')} reset={reset} />);

    expect(container.querySelector('[data-recovery-mode="lobby"]')).toBeInTheDocument();
    expect(screen.getByText('Màn hình sảnh chờ tạm gián đoạn')).toBeInTheDocument();
  });

  it('renders WidgetError as an iframe-safe retry card with zero navigation links', async () => {
    const user = userEvent.setup();
    const reset = jest.fn();

    const { container } = render(<WidgetError error={new Error('widget-boom')} reset={reset} />);

    expect(container.querySelector('[data-recovery-mode="widget"]')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('renders AdminConsoleError in Platform Governance mode with platform button and /admin link', async () => {
    const user = userEvent.setup();
    const reset = jest.fn();

    const { container } = render(
      <AdminConsoleError error={new Error('platform-boom')} reset={reset} />
    );

    expect(container.querySelector('section[data-recovery-mode="platform"]')).toBeInTheDocument();
    const retryButton = screen.getByRole('button', { name: 'Thử lại' });
    expect(retryButton.className).toContain('bg-nt-platform-accent');
    expect(screen.getByRole('link', { name: 'Về tổng quan nền tảng' })).toHaveAttribute(
      'href',
      '/admin'
    );

    await user.click(retryButton);
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('renders AdminConsoleNotFound in Platform Governance mode linking back to /admin', () => {
    const { container } = render(<AdminConsoleNotFound />);

    expect(container.querySelector('section[data-recovery-mode="platform"]')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Về tổng quan nền tảng' });
    expect(link).toHaveAttribute('href', '/admin');
    expect(link.className).toContain('bg-nt-platform-accent');
  });
});
