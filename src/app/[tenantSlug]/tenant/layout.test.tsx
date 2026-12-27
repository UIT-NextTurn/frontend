import { render, screen } from '@testing-library/react';

import TenantAdminLayout from './layout';

const mockRedirect = jest.fn((target: string) => {
  throw new Error(`NEXT_REDIRECT:${target}`);
});
const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

jest.mock('next/navigation', () => ({
  redirect: (target: string) => mockRedirect(target),
  usePathname: () => '/pk-alpha/tenant',
  useRouter: () => ({
    replace: jest.fn(),
    refresh: jest.fn(),
  }),
}));

function stubSessionCookie(session: {
  userId: string;
  email: string;
  fullName: string;
  primaryRole: 'SUPERADMIN' | 'TENANT_ADMIN' | 'COUNTER_STAFF';
  roles: string[];
  tenantCode: string | null;
}) {
  mockCookieGet.mockImplementation((name: string) => {
    if (name === 'nt_access_token') {
      return { name, value: 'valid-access-jwt' };
    }
    if (name === 'nt_session_meta') {
      return { name, value: JSON.stringify(session) };
    }
    return undefined;
  });
}

describe('/[tenantSlug]/tenant/layout.tsx', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
  });

  it('redirects unauthenticated visitors to /login with expiry context', async () => {
    mockCookieGet.mockReturnValue(undefined);

    await expect(
      TenantAdminLayout({
        params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
        children: <div>Child</div>,
      })
    ).rejects.toThrow(
      'NEXT_REDIRECT:/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Ftenant'
    );

    expect(mockRedirect).toHaveBeenCalledWith(
      '/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Ftenant'
    );
  });

  it('denies COUNTER_STAFF with a link back to their counter portal', async () => {
    stubSessionCookie({
      userId: 'cs-1',
      email: 'counter@pk-alpha.vn',
      fullName: 'Lê Minh',
      primaryRole: 'COUNTER_STAFF',
      roles: ['COUNTER_STAFF'],
      tenantCode: 'pk-alpha',
    });

    const ui = await TenantAdminLayout({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      children: <div>Child</div>,
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter'
    );
    expect(screen.queryByText('Child')).not.toBeInTheDocument();
  });

  it('denies cross-Tenant TENANT_ADMIN access', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await TenantAdminLayout({
      params: Promise.resolve({ tenantSlug: 'pk-beta' }),
      children: <div>Child</div>,
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant'
    );
  });

  it('renders the Operational shell and children for authorized TENANT_ADMIN', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await TenantAdminLayout({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      children: <div data-testid="nested-route">Nested Route</div>,
    });
    render(ui);

    expect(screen.getByLabelText('Điều hướng quản trị cơ sở')).toBeInTheDocument();
    expect(screen.getByTestId('nested-route')).toHaveTextContent('Nested Route');
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
  });
});
