import { render, screen } from '@testing-library/react';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import CounterQrKioskStandPage from './page';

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

jest.mock('@/features/discovery/tenant-profile', () => ({
  fetchTenantProfile: jest.fn(),
}));

jest.mock('@/features/counter/counter-qr-stand-screen', () => ({
  CounterQrStandScreen: ({
    tenantSlug,
    tenantCode,
    userId,
    tenantName,
    presentationMode,
  }: {
    tenantSlug?: string;
    tenantCode: string;
    userId: string;
    tenantName?: string;
    presentationMode?: string;
  }) => (
    <div
      data-testid="counter-qr-kiosk-screen-mock"
      data-tenant-slug={tenantSlug}
      data-tenant-code={tenantCode}
      data-user-id={userId}
      data-tenant-name={tenantName}
      data-presentation-mode={presentationMode}
    />
  ),
}));

const mockedFetchTenantProfile = jest.mocked(fetchTenantProfile);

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

describe('/[tenantSlug]/counter/qr/stand guard and kiosk stand entry', () => {
  beforeEach(() => {
    mockedFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });
  });

  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
    mockedFetchTenantProfile.mockReset();
  });

  it('redirects unauthenticated visitors to /login with context', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const expectedUrl = '/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Fcounter';
    await expect(
      CounterQrKioskStandPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) })
    ).rejects.toThrow(`NEXT_REDIRECT:${expectedUrl}`);

    expect(mockRedirect).toHaveBeenCalledWith(expectedUrl);
    expect(mockedFetchTenantProfile).not.toHaveBeenCalled();
  });

  it('renders CounterQrStandScreen in kiosk mode for COUNTER_STAFF and TENANT_ADMIN', async () => {
    stubSessionCookie({
      userId: 'cs-1',
      email: 'counter@pk-alpha.vn',
      fullName: 'Lê Minh',
      primaryRole: 'COUNTER_STAFF',
      roles: ['COUNTER_STAFF'],
      tenantCode: 'pk-alpha',
    });

    let ui = await CounterQrKioskStandPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    const first = render(ui);
    const mock = screen.getByTestId('counter-qr-kiosk-screen-mock');
    expect(mock).toHaveAttribute('data-tenant-slug', 'pk-alpha');
    expect(mock).toHaveAttribute('data-tenant-code', 'pk-alpha');
    expect(mock).toHaveAttribute('data-user-id', 'cs-1');
    expect(mock).toHaveAttribute('data-tenant-name', 'Phòng khám Alpha');
    expect(mock).toHaveAttribute('data-presentation-mode', 'kiosk');
    first.unmount();

    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    ui = await CounterQrKioskStandPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);
    expect(screen.getByTestId('counter-qr-kiosk-screen-mock')).toHaveAttribute(
      'data-user-id',
      'ta-1'
    );
    expect(screen.getByTestId('counter-qr-kiosk-screen-mock')).toHaveAttribute(
      'data-presentation-mode',
      'kiosk'
    );
  });

  it('does not leak tenantSlug as tenantName when the profile lookup fails', async () => {
    stubSessionCookie({
      userId: 'cs-1',
      email: 'counter@pk-alpha.vn',
      fullName: 'Lê Minh',
      primaryRole: 'COUNTER_STAFF',
      roles: ['COUNTER_STAFF'],
      tenantCode: 'pk-alpha',
    });
    mockedFetchTenantProfile.mockResolvedValueOnce({
      ok: false,
      status: 503,
      message: 'Không thể kết nối',
    });

    const ui = await CounterQrKioskStandPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    render(ui);

    expect(screen.getByTestId('counter-qr-kiosk-screen-mock')).toHaveAttribute(
      'data-tenant-name',
      ''
    );
  });

  it('denies disallowed roles and cross-Tenant access without fetching the profile', async () => {
    stubSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });
    let ui = await CounterQrKioskStandPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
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
    ui = await CounterQrKioskStandPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);
    expect(screen.getByRole('alert')).toHaveTextContent('thuộc cơ sở khác');
    expect(mockedFetchTenantProfile).not.toHaveBeenCalled();
  });
});
