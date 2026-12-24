import { render, screen } from '@testing-library/react';

import TenantNotificationsPage from './page';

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

jest.mock('@/features/tenant-admin/notifications/notifications-screen', () => ({
  NotificationsScreen: ({ tenantSlug }: { tenantSlug: string }) => (
    <div data-testid="tenant-notifications-screen">Notifications for {tenantSlug}</div>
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

describe('/[tenantSlug]/tenant/notifications page', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
  });

  it('falls back to tenantSlug when rendered without a session cookie (layout owns auth guard)', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const ui = await TenantNotificationsPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    const { container } = render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(container.firstElementChild).toHaveAttribute('data-mode', 'operational');
    expect(screen.getByRole('heading', { level: 1, name: 'Thông báo' })).toBeInTheDocument();
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByTestId('tenant-notifications-screen')).toHaveTextContent(
      'Notifications for pk-alpha'
    );
  });

  it('renders the Tenant Administrator header and mounts the notifications screen for authorized TENANT_ADMIN', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await TenantNotificationsPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    const { container } = render(ui);

    expect(container.firstElementChild).toHaveAttribute('data-mode', 'operational');
    expect(screen.getByText('Quản trị viên cơ sở')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Thông báo' })).toBeInTheDocument();
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Văn An')).toBeInTheDocument();
    expect(screen.getByText('admin@pk-alpha.vn')).toBeInTheDocument();
    expect(screen.getByTestId('tenant-notifications-screen')).toHaveTextContent(
      'Notifications for pk-alpha'
    );
  });
});
