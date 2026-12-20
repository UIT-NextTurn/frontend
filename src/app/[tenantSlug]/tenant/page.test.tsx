import { render, screen } from '@testing-library/react';

import TenantAdminPage from './page';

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

describe('/[tenantSlug]/tenant overview placeholder', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
    mockRedirect.mockClear();
  });

  it('falls back to tenantSlug when rendered without a session cookie (layout owns auth guard)', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const ui = await TenantAdminPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(screen.getByRole('main')).toHaveAttribute('data-mode', 'operational');
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Danh mục dịch vụ/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/services'
    );
  });

  it('renders Operational overview placeholder with resource quick links for authorized TENANT_ADMIN', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await TenantAdminPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(screen.getByRole('main')).toHaveAttribute('data-mode', 'operational');
    expect(screen.getByRole('heading', { level: 1, name: 'Tổng quan cơ sở' })).toBeInTheDocument();
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Văn An')).toBeInTheDocument();
    expect(screen.getByText('admin@pk-alpha.vn')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Danh mục dịch vụ/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/services'
    );
    expect(screen.getByRole('link', { name: /Lịch ca làm việc/i })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant/schedule'
    );
  });
});
