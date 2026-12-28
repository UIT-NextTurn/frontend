import { render, screen } from '@testing-library/react';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import { authorizeOperationalPortal } from '@/features/auth/operational-portal-guard';
import { authorizeTenantPortal } from '@/features/auth/tenant-portal-shell';
import { authorizeCounterPortal } from '@/features/counter/counter-portal-shell';

const mockRedirect = jest.fn<never, [string]>();
const mockGetServerSession = jest.fn<Promise<AuthUserSummary | null>, []>();
const mockResolveCurrentRequestPath = jest.fn<Promise<string>, [string]>();
const mockResolveResumeRedirectIfRefreshable = jest.fn<Promise<string | null>, [string]>();

jest.mock('server-only', () => ({}));

jest.mock('next/navigation', () => ({
  redirect: (url: string) => {
    mockRedirect(url);
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));

jest.mock('@/lib/auth/session-cookies', () => ({
  getServerSession: () => mockGetServerSession(),
  resolveCurrentRequestPath: (fallbackPath: string) => mockResolveCurrentRequestPath(fallbackPath),
  resolveResumeRedirectIfRefreshable: (nextPath: string) =>
    mockResolveResumeRedirectIfRefreshable(nextPath),
}));

const TENANT_ADMIN_SESSION: AuthUserSummary = {
  userId: 'user-admin-1',
  email: 'admin@pk-alpha.vn',
  fullName: 'Nguyễn Văn An',
  primaryRole: 'TENANT_ADMIN',
  roles: ['TENANT_ADMIN'],
  tenantCode: 'pk-alpha',
};

const COUNTER_STAFF_SESSION: AuthUserSummary = {
  userId: 'user-counter-1',
  email: 'counter@pk-alpha.vn',
  fullName: 'Lê Minh',
  primaryRole: 'COUNTER_STAFF',
  roles: ['COUNTER_STAFF'],
  tenantCode: 'pk-alpha',
};

const SUPERADMIN_SESSION: AuthUserSummary = {
  userId: 'user-super-1',
  email: 'root@nextturn.vn',
  fullName: 'Quản trị nền tảng',
  primaryRole: 'SUPERADMIN',
  roles: ['SUPERADMIN'],
  tenantCode: null,
};

describe('authorizeOperationalPortal', () => {
  beforeEach(() => {
    mockRedirect.mockReset();
    mockGetServerSession.mockReset();
    mockResolveCurrentRequestPath.mockReset();
    mockResolveResumeRedirectIfRefreshable.mockReset();
  });

  it('redirects unauthenticated requests to the resume URL when session is refreshable', async () => {
    mockGetServerSession.mockResolvedValue(null);
    mockResolveCurrentRequestPath.mockResolvedValue('/pk-alpha/tenant/services');
    mockResolveResumeRedirectIfRefreshable.mockResolvedValue(
      '/api/auth/resume?next=%2Fpk-alpha%2Ftenant%2Fservices'
    );

    await expect(
      authorizeOperationalPortal({
        tenantSlug: 'pk-alpha',
        fallbackPath: '/pk-alpha/tenant',
        allowedRoles: new Set(['TENANT_ADMIN']),
      })
    ).rejects.toThrow('NEXT_REDIRECT:/api/auth/resume?next=%2Fpk-alpha%2Ftenant%2Fservices');

    expect(mockResolveCurrentRequestPath).toHaveBeenCalledWith('/pk-alpha/tenant');
    expect(mockResolveResumeRedirectIfRefreshable).toHaveBeenCalledWith(
      '/pk-alpha/tenant/services'
    );
    expect(mockRedirect).toHaveBeenCalledWith(
      '/api/auth/resume?next=%2Fpk-alpha%2Ftenant%2Fservices'
    );
  });

  it('redirects unauthenticated requests to /login with return context when not refreshable', async () => {
    mockGetServerSession.mockResolvedValue(null);
    mockResolveCurrentRequestPath.mockResolvedValue('/pk-alpha/counter/intake');
    mockResolveResumeRedirectIfRefreshable.mockResolvedValue(null);

    await expect(
      authorizeOperationalPortal({
        tenantSlug: 'pk-alpha',
        fallbackPath: '/pk-alpha/counter',
        allowedRoles: new Set(['COUNTER_STAFF', 'TENANT_ADMIN']),
      })
    ).rejects.toThrow(
      'NEXT_REDIRECT:/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter%2Fintake'
    );
  });

  it('returns PortalAccessDenied with tenant mismatch copy when a non-SUPERADMIN accesses another Tenant', async () => {
    mockGetServerSession.mockResolvedValue(COUNTER_STAFF_SESSION);

    const result = await authorizeOperationalPortal({
      tenantSlug: 'pk-beta',
      fallbackPath: '/pk-beta/counter',
      allowedRoles: new Set(['COUNTER_STAFF', 'TENANT_ADMIN']),
    });

    expect(result.authorized).toBe(false);
    if (!result.authorized) {
      render(<>{result.deniedView}</>);
      expect(
        screen.getByText(
          'Tài khoản này thuộc cơ sở khác và không có quyền truy cập mã cơ sở đang chọn.'
        )
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
        'href',
        '/pk-alpha/counter'
      );
    }
  });

  it('returns PortalAccessDenied with role mismatch copy when role is disallowed or SUPERADMIN', async () => {
    mockGetServerSession.mockResolvedValue(SUPERADMIN_SESSION);

    const result = await authorizeOperationalPortal({
      tenantSlug: 'pk-alpha',
      fallbackPath: '/pk-alpha/tenant',
      allowedRoles: new Set(['TENANT_ADMIN']),
    });

    expect(result.authorized).toBe(false);
    if (!result.authorized) {
      render(<>{result.deniedView}</>);
      expect(
        screen.getByText('Vai trò hiện tại không có quyền mở cổng làm việc này.')
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
        'href',
        '/admin'
      );
    }
  });

  it('returns authorized session and tenantCode when role and Tenant match', async () => {
    mockGetServerSession.mockResolvedValue(TENANT_ADMIN_SESSION);

    const result = await authorizeOperationalPortal({
      tenantSlug: 'pk-alpha',
      fallbackPath: '/pk-alpha/tenant',
      allowedRoles: new Set(['TENANT_ADMIN']),
    });

    expect(result).toEqual({
      authorized: true,
      session: TENANT_ADMIN_SESSION,
      tenantCode: 'pk-alpha',
    });
  });

  it('delegates authorizeTenantPortal and preserves its return shape', async () => {
    mockGetServerSession.mockResolvedValue(TENANT_ADMIN_SESSION);

    const authorizedResult = await authorizeTenantPortal({
      tenantSlug: 'pk-alpha',
      requiredRole: 'TENANT_ADMIN',
    });
    expect(authorizedResult).toEqual({ authorized: true, session: TENANT_ADMIN_SESSION });

    mockGetServerSession.mockResolvedValue(COUNTER_STAFF_SESSION);
    const deniedResult = await authorizeTenantPortal({
      tenantSlug: 'pk-alpha',
      requiredRole: 'TENANT_ADMIN',
    });
    expect(deniedResult.authorized).toBe(false);
  });

  it('delegates authorizeCounterPortal for both COUNTER_STAFF and TENANT_ADMIN', async () => {
    mockGetServerSession.mockResolvedValue(COUNTER_STAFF_SESSION);
    const staffResult = await authorizeCounterPortal({ tenantSlug: 'pk-alpha' });
    expect(staffResult).toEqual({
      authorized: true,
      session: COUNTER_STAFF_SESSION,
      tenantCode: 'pk-alpha',
    });

    mockGetServerSession.mockResolvedValue(TENANT_ADMIN_SESSION);
    const adminResult = await authorizeCounterPortal({ tenantSlug: 'pk-alpha' });
    expect(adminResult).toEqual({
      authorized: true,
      session: TENANT_ADMIN_SESSION,
      tenantCode: 'pk-alpha',
    });
  });
});
