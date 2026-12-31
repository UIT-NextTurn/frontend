import { render, screen } from '@testing-library/react';

import TenantAnalyticsPage from './page';

const mockRedirect = jest.fn((target: string) => {
  throw new Error(`NEXT_REDIRECT:${target}`);
});
const mockCookieGet = jest.fn();
const mockResolveTenantTimeZone = jest.fn<Promise<string>, [string]>(async () => 'UTC');

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
}));

jest.mock('next/navigation', () => ({
  redirect: (target: string) => mockRedirect(target),
}));

jest.mock('@/lib/bff/tenant-timezone', () => ({
  resolveTenantTimeZone: (tenantCode: string) => mockResolveTenantTimeZone(tenantCode),
}));

jest.mock('@/features/tenant-admin/analytics/analytics-screen', () => ({
  TenantAnalyticsScreen: ({
    tenantSlug,
    tenantTimeZone,
  }: {
    tenantSlug: string;
    tenantTimeZone?: string;
  }) => (
    <div data-testid="tenant-analytics-screen" data-tenant-timezone={tenantTimeZone ?? ''}>
      Analytics for {tenantSlug}
    </div>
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

describe('/[tenantSlug]/tenant/analytics page', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
  });

  it('falls back to tenantSlug when rendered without a session cookie (layout owns auth guard)', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const ui = await TenantAnalyticsPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    const { container } = render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(container.firstElementChild).toHaveAttribute('data-mode', 'operational');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Phân tích và báo cáo' })
    ).toBeInTheDocument();
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByTestId('tenant-analytics-screen')).toHaveTextContent(
      'Analytics for pk-alpha'
    );
  });

  it('renders the Tenant Administrator header and mounts the analytics screen for authorized TENANT_ADMIN', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await TenantAnalyticsPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    const { container } = render(ui);

    expect(container.firstElementChild).toHaveAttribute('data-mode', 'operational');
    expect(screen.getByText('Quản trị viên cơ sở')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Phân tích và báo cáo' })
    ).toBeInTheDocument();
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Văn An')).toBeInTheDocument();
    expect(screen.getByText('admin@pk-alpha.vn')).toBeInTheDocument();
    expect(screen.getByTestId('tenant-analytics-screen')).toHaveTextContent(
      'Analytics for pk-alpha'
    );
    expect(mockResolveTenantTimeZone).toHaveBeenCalledWith('pk-alpha');
    expect(screen.getByTestId('tenant-analytics-screen')).toHaveAttribute(
      'data-tenant-timezone',
      'UTC'
    );
  });

  it('propagates a non-UTC Tenant timezone resolved from server calendar settings', async () => {
    mockResolveTenantTimeZone.mockResolvedValueOnce('Asia/Ho_Chi_Minh');

    const ui = await TenantAnalyticsPage({ params: Promise.resolve({ tenantSlug: 'pk-ict' }) });
    render(ui);

    expect(mockResolveTenantTimeZone).toHaveBeenCalledWith('pk-ict');
    expect(screen.getByTestId('tenant-analytics-screen')).toHaveAttribute(
      'data-tenant-timezone',
      'Asia/Ho_Chi_Minh'
    );
  });
});
