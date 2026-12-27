import { render, screen } from '@testing-library/react';

import CounterIntakePage from './page';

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
}));

jest.mock('@/features/counter/counter-intake-screen', () => ({
  CounterIntakeScreen: ({
    tenantSlug,
    tenantCode,
    userId,
  }: {
    tenantSlug: string;
    tenantCode: string;
    userId: string;
  }) => (
    <div
      data-testid="counter-intake-screen-mock"
      data-tenant-slug={tenantSlug}
      data-tenant-code={tenantCode}
      data-user-id={userId}
    />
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

describe('/[tenantSlug]/counter/intake guard and entry', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
  });

  it('redirects unauthenticated visitors to /login with context', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const expectedUrl = '/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter';
    await expect(
      CounterIntakePage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) })
    ).rejects.toThrow(`NEXT_REDIRECT:${expectedUrl}`);
    expect(mockRedirect).toHaveBeenCalledWith(expectedUrl);
  });

  it('renders the intake screen for authenticated COUNTER_STAFF and TENANT_ADMIN', async () => {
    stubSessionCookie({
      userId: 'cs-1',
      email: 'counter@pk-alpha.vn',
      fullName: 'Lê Minh',
      primaryRole: 'COUNTER_STAFF',
      roles: ['COUNTER_STAFF'],
      tenantCode: 'pk-alpha',
    });
    let ui = await CounterIntakePage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    const { unmount } = render(ui);
    expect(screen.getByTestId('counter-intake-screen-mock')).toHaveAttribute(
      'data-tenant-slug',
      'pk-alpha'
    );
    expect(screen.getByTestId('counter-intake-screen-mock')).toHaveAttribute(
      'data-tenant-code',
      'pk-alpha'
    );
    expect(screen.getByTestId('counter-intake-screen-mock')).toHaveAttribute(
      'data-user-id',
      'cs-1'
    );
    unmount();

    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });
    ui = await CounterIntakePage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);
    expect(screen.getByTestId('counter-intake-screen-mock')).toHaveAttribute(
      'data-user-id',
      'ta-1'
    );
  });

  it('denies disallowed roles and cross-Tenant access', async () => {
    stubSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });
    let ui = await CounterIntakePage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    const first = render(ui);
    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    first.unmount();

    stubSessionCookie({
      userId: 'cs-2',
      email: 'counter@pk-beta.vn',
      fullName: 'Trần Văn B',
      primaryRole: 'COUNTER_STAFF',
      roles: ['COUNTER_STAFF'],
      tenantCode: 'pk-beta',
    });
    ui = await CounterIntakePage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);
    expect(screen.getByRole('alert')).toHaveTextContent('thuộc cơ sở khác');
  });
});
