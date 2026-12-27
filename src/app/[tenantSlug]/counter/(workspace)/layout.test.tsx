import { render, screen } from '@testing-library/react';

import CounterWorkspaceLayout from './layout';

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
  usePathname: () => '/pk-alpha/counter',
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

describe('/[tenantSlug]/counter/(workspace)/layout.tsx', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
  });

  it('redirects unauthenticated visitors to /login with context', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const expectedUrl = '/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter';
    await expect(
      CounterWorkspaceLayout({
        params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
        children: <div>Child</div>,
      })
    ).rejects.toThrow(`NEXT_REDIRECT:${expectedUrl}`);

    expect(mockRedirect).toHaveBeenCalledWith(expectedUrl);
  });

  it('renders the counter shell for authenticated COUNTER_STAFF', async () => {
    stubSessionCookie({
      userId: 'cs-1',
      email: 'counter@pk-alpha.vn',
      fullName: 'Lê Minh',
      primaryRole: 'COUNTER_STAFF',
      roles: ['COUNTER_STAFF'],
      tenantCode: 'pk-alpha',
    });

    const ui = await CounterWorkspaceLayout({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      children: <div data-testid="nested-counter-route">Nested</div>,
    });
    render(ui);

    expect(screen.getByLabelText('Điều hướng nhân viên quầy')).toBeInTheDocument();
    expect(screen.getByText('Nhân viên quầy')).toBeInTheDocument();
    expect(screen.getByTestId('nested-counter-route')).toHaveTextContent('Nested');
    expect(screen.getByRole('link', { name: 'Bảng điều phối' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter'
    );
    expect(screen.getByRole('link', { name: 'Tiếp nhận tại quầy' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter/intake'
    );
    expect(screen.getByRole('link', { name: 'Màn hình QR' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter/qr'
    );
  });

  it('also allows authenticated TENANT_ADMIN Tenant Staff into the counter shell', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await CounterWorkspaceLayout({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      children: <div data-testid="nested-counter-route">Nested</div>,
    });
    render(ui);

    expect(screen.getByLabelText('Điều hướng nhân viên quầy')).toBeInTheDocument();
    expect(screen.getByText('Quản trị viên cơ sở')).toBeInTheDocument();
    expect(screen.getByTestId('nested-counter-route')).toHaveTextContent('Nested');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('denies SUPERADMIN with a link back to the platform portal', async () => {
    stubSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });

    const ui = await CounterWorkspaceLayout({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      children: <div>Child</div>,
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
      'href',
      '/admin'
    );
  });

  it('denies cross-Tenant COUNTER_STAFF access cleanly', async () => {
    stubSessionCookie({
      userId: 'cs-2',
      email: 'counter@pk-beta.vn',
      fullName: 'Trần Văn B',
      primaryRole: 'COUNTER_STAFF',
      roles: ['COUNTER_STAFF'],
      tenantCode: 'pk-beta',
    });

    const ui = await CounterWorkspaceLayout({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      children: <div>Child</div>,
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    expect(screen.getByRole('alert')).toHaveTextContent('thuộc cơ sở khác');
    expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
      'href',
      '/pk-beta/counter'
    );
    expect(screen.queryByText('Child')).not.toBeInTheDocument();
  });
});
