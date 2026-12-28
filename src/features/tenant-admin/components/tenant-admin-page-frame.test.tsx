import { render, screen } from '@testing-library/react';

import {
  getTenantAdminPageHeaderProps,
  TenantAdminPageFrame,
} from '@/features/tenant-admin/components/tenant-admin-page-frame';

const mockCookieGet = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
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

describe('TenantAdminPageFrame', () => {
  it('renders the operational wrapper, max-w-[1120px] container, header, and operator identity', () => {
    const { container } = render(
      <TenantAdminPageFrame
        title="Thông báo"
        tenantCode="pk-alpha"
        fullName="Nguyễn Văn An"
        email="admin@pk-alpha.vn"
      >
        <div data-testid="frame-child">Child content</div>
      </TenantAdminPageFrame>
    );

    const outer = container.firstElementChild;
    expect(outer).toHaveAttribute('data-mode', 'operational');
    expect(outer?.firstElementChild).toHaveClass('max-w-[1120px]');
    expect(screen.getByText('Quản trị viên cơ sở')).toBeInTheDocument();
    expect(screen.getByText('pk-alpha')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Thông báo' })).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Văn An')).toBeInTheDocument();
    expect(screen.getByText('admin@pk-alpha.vn')).toBeInTheDocument();
    expect(screen.getByTestId('frame-child')).toHaveTextContent('Child content');
  });

  it('omits the operator identity block when fullName and email are empty', () => {
    render(
      <TenantAdminPageFrame title="Tổng quan cơ sở" tenantCode="pk-alpha">
        <div>Content</div>
      </TenantAdminPageFrame>
    );

    const header = screen.getByRole('banner');
    expect(header.querySelector('.text-right')).toBeNull();
  });

  it('renders only email when fullName is empty', () => {
    render(
      <TenantAdminPageFrame
        title="Tổng quan cơ sở"
        tenantCode="pk-alpha"
        fullName=""
        email="admin@pk-alpha.vn"
      >
        <div>Content</div>
      </TenantAdminPageFrame>
    );

    expect(screen.getByText('admin@pk-alpha.vn')).toBeInTheDocument();
    const header = screen.getByRole('banner');
    expect(header.querySelectorAll('.text-right p')).toHaveLength(1);
  });
});

describe('getTenantAdminPageHeaderProps', () => {
  afterEach(() => {
    mockCookieGet.mockReset();
  });

  it('extracts tenantCode, fullName, and email from the session cookie', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    await expect(getTenantAdminPageHeaderProps('fallback-slug')).resolves.toEqual({
      tenantCode: 'pk-alpha',
      fullName: 'Nguyễn Văn An',
      email: 'admin@pk-alpha.vn',
    });
  });

  it('falls back to tenantSlug and empty identity strings when no session cookie exists', async () => {
    mockCookieGet.mockReturnValue(undefined);

    await expect(getTenantAdminPageHeaderProps('pk-alpha')).resolves.toEqual({
      tenantCode: 'pk-alpha',
      fullName: '',
      email: '',
    });
  });

  it('falls back to tenantSlug when session tenantCode is null', async () => {
    stubSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });

    await expect(getTenantAdminPageHeaderProps('pk-alpha')).resolves.toEqual({
      tenantCode: 'pk-alpha',
      fullName: 'Quản trị nền tảng',
      email: 'super@nextturn.vn',
    });
  });
});
