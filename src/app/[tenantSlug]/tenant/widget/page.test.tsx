import { render, screen } from '@testing-library/react';

import { readProjectSource } from '@test-support/read-project-source';
import { getWidgetTenantPublicConfig } from '@/lib/widget/widget-config';

import TenantWidgetSetupPage from './page';

jest.mock('@/lib/widget/widget-config', () => ({
  getWidgetTenantPublicConfig: jest.fn(),
}));

const mockedGetWidgetPublicConfig = jest.mocked(getWidgetTenantPublicConfig);

const mockRedirect = jest.fn((target: string) => {
  throw new Error(`NEXT_REDIRECT:${target}`);
});
const mockReplace = jest.fn();
const mockRefresh = jest.fn();
const mockCookieGet = jest.fn();
const mockHeaders = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockCookieGet,
  })),
  headers: () => mockHeaders(),
}));

jest.mock('next/navigation', () => ({
  redirect: (target: string) => mockRedirect(target),
  useRouter: () => ({
    replace: mockReplace,
    refresh: mockRefresh,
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

describe('/[tenantSlug]/tenant/widget', () => {
  const secretValue = 'nt_sec_must_never_leak_987654321';

  beforeEach(() => {
    mockedGetWidgetPublicConfig.mockImplementation(async (tenantSlug: string) => {
      if (tenantSlug === 'pk-alpha') {
        return {
          configured: true,
          widgetApiKey: 'nt_pub_alpha_001',
          allowedOrigins: ['https://portal.business.vn'],
          hasSecret: true,
        };
      }
      return {
        configured: false,
        widgetApiKey: null,
        allowedOrigins: [],
        hasSecret: false,
      };
    });
    mockHeaders.mockResolvedValue(
      new Headers({
        'x-forwarded-host': 'booking.nextturn.vn',
        'x-forwarded-proto': 'https',
      })
    );
  });

  afterEach(() => {
    mockedGetWidgetPublicConfig.mockReset();
    mockCookieGet.mockReset();
    mockHeaders.mockReset();
    mockRedirect.mockClear();
    mockReplace.mockReset();
    mockRefresh.mockReset();
    jest.restoreAllMocks();
  });

  it('redirects unauthenticated visitors to /login with context', async () => {
    mockCookieGet.mockReturnValue(undefined);

    const expectedUrl = '/login?reason=expired&tenantCode=pk-alpha&next=%2Fpk-alpha%2Ftenant';
    await expect(
      TenantWidgetSetupPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) })
    ).rejects.toThrow(`NEXT_REDIRECT:${expectedUrl}`);

    expect(mockRedirect).toHaveBeenCalledWith(expectedUrl);
  });

  it('renders access-denied view linking back to /pk-alpha/counter for COUNTER_STAFF', async () => {
    stubSessionCookie({
      userId: 'cs-1',
      email: 'counter@pk-alpha.vn',
      fullName: 'Lê Minh',
      primaryRole: 'COUNTER_STAFF',
      roles: ['COUNTER_STAFF'],
      tenantCode: 'pk-alpha',
    });

    const ui = await TenantWidgetSetupPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
      'href',
      '/pk-alpha/counter'
    );
  });

  it('renders access-denied view when TENANT_ADMIN visits another tenantSlug', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await TenantWidgetSetupPage({ params: Promise.resolve({ tenantSlug: 'pk-beta' }) });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
      'href',
      '/pk-alpha/tenant'
    );
  });

  it('renders access-denied view linking to /admin when SUPERADMIN visits the tenant widget setup route', async () => {
    stubSessionCookie({
      userId: 'sa-1',
      email: 'super@nextturn.vn',
      fullName: 'Quản trị nền tảng',
      primaryRole: 'SUPERADMIN',
      roles: ['SUPERADMIN'],
      tenantCode: null,
    });

    const ui = await TenantWidgetSetupPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Truy cập bị từ chối');
    expect(screen.getByRole('link', { name: 'Quay lại cổng của bạn' })).toHaveAttribute(
      'href',
      '/admin'
    );
  });

  it('renders configured widget setup in Operational mode for authorized TENANT_ADMIN without leaking widgetSecretKey', async () => {
    stubSessionCookie({
      userId: 'ta-1',
      email: 'admin@pk-alpha.vn',
      fullName: 'Nguyễn Văn An',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-alpha',
    });

    const ui = await TenantWidgetSetupPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    const { container } = render(ui);

    expect(container.firstElementChild).toHaveAttribute('data-mode', 'operational');
    expect(screen.queryByRole('button', { name: 'Đăng xuất' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tích hợp Widget đặt lịch' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Đã kích hoạt bởi hỗ trợ nền tảng');
    expect(screen.getByText('nt_pub_alpha_001')).toBeInTheDocument();
    expect(screen.getByText('Đã cấp phát - lưu trữ bảo mật phía máy chủ')).toBeInTheDocument();
    expect(screen.getByText('https://portal.business.vn')).toBeInTheDocument();

    expect(container.innerHTML).not.toContain(secretValue);
    expect(container.innerHTML).not.toContain('widgetSecretKey');
  });

  it('renders unconfigured state when the tenant has no WIDGET_TENANTS_CONFIG entry', async () => {
    stubSessionCookie({
      userId: 'ta-2',
      email: 'admin@pk-beta.vn',
      fullName: 'Trần Thị Bình',
      primaryRole: 'TENANT_ADMIN',
      roles: ['TENANT_ADMIN'],
      tenantCode: 'pk-beta',
    });

    const ui = await TenantWidgetSetupPage({ params: Promise.resolve({ tenantSlug: 'pk-beta' }) });
    const { container } = render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Chưa cấu hình tích hợp nhúng');
    expect(container.innerHTML).not.toContain(secretValue);
    expect(container.innerHTML).not.toContain('widgetSecretKey');
  });

  it('never references widgetSecretKey or WIDGET_TENANTS_CONFIG in client setup screen source', () => {
    const clientSource = readProjectSource('src/features/widget/tenant-widget-setup-screen.tsx');
    expect(clientSource).not.toContain('widgetSecretKey');
    expect(clientSource).not.toContain('WIDGET_TENANTS_CONFIG');
  });
});
