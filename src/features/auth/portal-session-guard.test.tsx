import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { notifyPortalSessionExpired, PortalSessionGuard } from './portal-session-guard';

const mockUsePathname = jest.fn<string, []>();

jest.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
}));

describe('PortalSessionGuard', () => {
  afterEach(() => {
    mockUsePathname.mockReset();
    window.history.replaceState({}, '', '/');
  });

  it('switches from portal children to context-preserving Tenant recovery card on notifyPortalSessionExpired', () => {
    mockUsePathname.mockReturnValue('/pk-alpha/tenant/schedule');
    window.history.replaceState({}, '', '/pk-alpha/tenant/schedule?week=next');

    render(
      <PortalSessionGuard portal="tenant" tenantCode="pk-alpha">
        <div data-testid="protected-content">Active workspace</div>
      </PortalSessionGuard>
    );

    expect(screen.getByTestId('protected-content')).toBeInTheDocument();

    act(() => {
      notifyPortalSessionExpired();
    });

    expect(screen.queryByTestId('protected-content')).not.toBeInTheDocument();
    expect(screen.getByTestId('portal-session-expired-card')).toBeInTheDocument();
    expect(screen.getByText('Phiên làm việc đã hết hạn')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đăng nhập lại' })).toHaveAttribute(
      'href',
      '/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Ftenant%2Fschedule%3Fweek%3Dnext'
    );
  });

  it('builds /admin/login recovery link for platform admin portal and supports optional retry', async () => {
    const user = userEvent.setup();
    mockUsePathname.mockReturnValue('/admin/quotas');
    window.history.replaceState({}, '', '/admin/quotas');

    render(
      <PortalSessionGuard portal="admin" allowRetry>
        <div data-testid="admin-content">Admin workspace</div>
      </PortalSessionGuard>
    );

    act(() => {
      notifyPortalSessionExpired();
    });

    expect(screen.getByRole('link', { name: 'Đăng nhập lại' })).toHaveAttribute(
      'href',
      '/admin/login?reason=expired&next=%2Fadmin%2Fquotas'
    );

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(screen.getByTestId('admin-content')).toBeInTheDocument();
  });
});
