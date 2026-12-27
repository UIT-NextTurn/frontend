import { render, screen } from '@testing-library/react';

import CounterStaffPage from './page';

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
  useRouter: () => ({
    replace: jest.fn(),
    refresh: jest.fn(),
  }),
}));

jest.mock('@/features/counter/counter-console', () => ({
  CounterConsole: ({ tenantCode, userId }: { tenantCode: string; userId: string }) => (
    <div data-testid="counter-console-mock" data-tenant-code={tenantCode} data-user-id={userId} />
  ),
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

describe('/[tenantSlug]/counter guard and console entry', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
  });

  it('redirects unauthenticated visitors to /login with context', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const expectedUrl = '/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter';
    await expect(
      CounterStaffPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) })
    ).rejects.toThrow(`NEXT_REDIRECT:${expectedUrl}`);

    expect(mockRedirect).toHaveBeenCalledWith(expectedUrl);
  });

  it('renders the Counter Console for authenticated COUNTER_STAFF', async () => {
    stubSessionCookie({
      userId: 'cs-1',
      email: 'counter@pk-alpha.vn',
      fullName: 'Lê Minh',
      primaryRole: 'COUNTER_STAFF',
      roles: ['COUNTER_STAFF'],
      tenantCode: 'pk-alpha',
    });

    const ui = await CounterStaffPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    const consoleMock = screen.getByTestId('counter-console-mock');
    expect(consoleMock).toHaveAttribute('data-tenant-code', 'pk-alpha');
    expect(consoleMock).toHaveAttribute('data-user-id', 'cs-1');
  });

  it('also allows authenticated TENANT_ADMIN into the Counter Console', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await CounterStaffPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    const consoleMock = screen.getByTestId('counter-console-mock');
    expect(consoleMock).toHaveAttribute('data-tenant-code', 'pk-alpha');
    expect(consoleMock).toHaveAttribute('data-user-id', 'ta-1');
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

    const ui = await CounterStaffPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    expect(screen.getByRole('alert')).not.toHaveTextContent('403');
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

    const ui = await CounterStaffPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('thuộc cơ sở khác');
    expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
      'href',
      '/pk-beta/counter'
    );
  });
});
