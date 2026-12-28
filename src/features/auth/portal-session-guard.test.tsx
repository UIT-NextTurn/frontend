import { act, render, screen } from '@testing-library/react';

import {
  notifyPortalSessionExpired,
  PortalSessionGuard,
  portalSessionNavigator,
} from './portal-session-guard';

const mockUsePathname = jest.fn<string, []>();

jest.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
}));

describe('PortalSessionGuard', () => {
  afterEach(() => {
    mockUsePathname.mockReset();
    jest.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  it('unmounts portal children and navigates directly to /login with context on notifyPortalSessionExpired', () => {
    mockUsePathname.mockReturnValue('/pk-alpha/tenant/schedule');
    window.history.replaceState({}, '', '/pk-alpha/tenant/schedule?week=next');
    const assignSpy = jest.spyOn(portalSessionNavigator, 'assign').mockImplementation(() => {});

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
    expect(screen.queryByTestId('portal-session-expired-card')).not.toBeInTheDocument();
    expect(assignSpy).toHaveBeenCalledTimes(1);
    expect(assignSpy).toHaveBeenCalledWith(
      '/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Ftenant%2Fschedule%3Fweek%3Dnext'
    );
  });

  it('navigates directly to /admin/login for platform admin portal and guards against duplicate redirects', () => {
    mockUsePathname.mockReturnValue('/admin/quotas');
    window.history.replaceState({}, '', '/admin/quotas');
    const assignSpy = jest.spyOn(portalSessionNavigator, 'assign').mockImplementation(() => {});

    render(
      <PortalSessionGuard portal="admin" allowRetry>
        <div data-testid="admin-content">Admin workspace</div>
      </PortalSessionGuard>
    );

    act(() => {
      notifyPortalSessionExpired();
      notifyPortalSessionExpired();
    });

    expect(screen.queryByTestId('admin-content')).not.toBeInTheDocument();
    expect(assignSpy).toHaveBeenCalledTimes(1);
    expect(assignSpy).toHaveBeenCalledWith('/admin/login?reason=expired&next=%2Fadmin%2Fquotas');
  });
});
