import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { portalSessionNavigator } from '@/features/auth/portal-session-guard';

import { PlatformGovernanceShell } from './platform-governance-shell';

const mockUsePathname = jest.fn<string, []>();
const mockReplace = jest.fn();
const mockRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({
    replace: mockReplace,
    refresh: mockRefresh,
  }),
}));

function renderShell() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <PlatformGovernanceShell adminName="Nguyễn Quản Trị" adminEmail="superadmin@nextturn.vn">
        <div data-testid="platform-child">Platform overview</div>
      </PlatformGovernanceShell>
    </QueryClientProvider>
  );
}

describe('PlatformGovernanceShell', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/admin/tenants');
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/health')) {
        return new Response(JSON.stringify({ status: 'UP' }), { status: 200 });
      }
      if (url.startsWith('/api/admin/tenants')) {
        return new Response(JSON.stringify({ success: true, data: { totalElements: 4 } }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
    });
  });

  afterEach(() => {
    mockUsePathname.mockReset();
    mockReplace.mockReset();
    mockRefresh.mockReset();
    jest.restoreAllMocks();
  });

  it('renders skip link, accessible aside landmark, global scope banner, pending badge, and main target', async () => {
    renderShell();

    const skipLink = screen.getByRole('link', { name: 'Chuyển đến nội dung chính' });
    expect(skipLink).toHaveAttribute('href', '#main-content');

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');

    const aside = screen.getByLabelText('Điều hướng quản trị nền tảng');
    expect(aside.tagName).toBe('ASIDE');
    expect(aside.className).toContain('hidden');
    expect(aside.className).toContain('md:flex');
    expect(aside.className).toContain('w-60');

    expect(screen.getByText('Toàn nền tảng')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Quản Trị')).toBeInTheDocument();
    expect(screen.getByText('superadmin@nextturn.vn')).toBeInTheDocument();
    expect(screen.getByTestId('platform-child')).toHaveTextContent('Platform overview');

    const logoutButton = screen.getByRole('button', { name: 'Đăng xuất' });
    expect(logoutButton.className).toContain('focus-visible:outline-2');
    expect(logoutButton.className).toContain('focus-visible:outline-offset-2');
    expect(logoutButton.className).toContain('focus-visible:outline-nt-focus-ring-inverse');

    await waitFor(() => {
      const badge = document.querySelector('[data-pending-badge="true"]');
      expect(badge).toHaveTextContent('4');
    });
  });

  it('opens and closes the responsive mobile drawer with Escape and returns focus to trigger', async () => {
    const user = userEvent.setup();
    renderShell();

    const trigger = screen.getByRole('button', { name: 'Mở menu điều hướng' });
    await user.click(trigger);

    expect(
      screen.getByRole('dialog', { name: 'Điều hướng quản trị nền tảng' })
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('redirects directly to context-preserving /admin/login when pending badge gets 401 and refresh fails', async () => {
    mockUsePathname.mockReturnValue('/admin/quotas');
    const assignSpy = jest.spyOn(portalSessionNavigator, 'assign').mockImplementation(() => {});
    jest.spyOn(global, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/health')) {
        return new Response(JSON.stringify({ status: 'UP' }), { status: 200 });
      }
      if (url.startsWith('/api/admin/tenants')) {
        return new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 });
      }
      if (url.startsWith('/api/auth/refresh')) {
        return new Response(JSON.stringify({ message: 'Expired' }), { status: 401 });
      }
      return new Response(JSON.stringify({ success: true, data: {} }), { status: 200 });
    });

    renderShell();

    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith('/admin/login?reason=expired&next=%2Fadmin%2Fquotas');
    });
    expect(assignSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('platform-child')).not.toBeInTheDocument();
  });
});
