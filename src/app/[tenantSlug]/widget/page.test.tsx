import { render, screen } from '@testing-library/react';
import { notFound } from 'next/navigation';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { readProjectSource } from '@test-support/read-project-source';
import { getWidgetTenantPublicConfig } from '@/lib/widget/widget-config';

import TenantWidgetPage from './page';

const mockedRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  useRouter: () => ({
    refresh: mockedRefresh,
  }),
}));

jest.mock('@/features/discovery/tenant-profile', () => ({
  fetchTenantProfile: jest.fn(),
}));

jest.mock('@/lib/widget/widget-config', () => ({
  getWidgetTenantPublicConfig: jest.fn(),
}));

jest.mock('@/features/widget/widget-shell', () => ({
  WidgetShell: (props: Record<string, unknown>) => (
    <div data-testid="mock-widget-shell" data-props={JSON.stringify(props)} />
  ),
}));

const mockedFetchTenantProfile = jest.mocked(fetchTenantProfile);
const mockedGetWidgetPublicConfig = jest.mocked(getWidgetTenantPublicConfig);
const mockedNotFound = jest.mocked(notFound);

describe('TenantWidgetPage', () => {
  beforeEach(() => {
    mockedFetchTenantProfile.mockReset();
    mockedGetWidgetPublicConfig.mockReset();
    mockedNotFound.mockClear();
  });

  it('passes only public config (no widgetSecretKey or widgetApiKey) to WidgetShell for active Tenants', async () => {
    mockedFetchTenantProfile.mockResolvedValueOnce({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });
    mockedGetWidgetPublicConfig.mockResolvedValueOnce({
      configured: true,
      widgetApiKey: 'nt_pub_alpha',
      allowedOrigins: ['https://portal.business.vn'],
      hasSecret: true,
    });

    const element = await TenantWidgetPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    render(element);

    const shell = screen.getByTestId('mock-widget-shell');
    const serializedProps = shell.getAttribute('data-props') ?? '';
    expect(JSON.parse(serializedProps)).toEqual({
      tenantSlug: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      allowedOrigins: ['https://portal.business.vn'],
      configured: true,
    });
    expect(serializedProps).not.toContain('widgetSecretKey');
    expect(serializedProps).not.toContain('nt_pub_alpha');
  });

  it('invokes notFound() when the Tenant profile returns HTTP 404', async () => {
    mockedFetchTenantProfile.mockResolvedValueOnce({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập.',
    });

    await expect(
      TenantWidgetPage({
        params: Promise.resolve({ tenantSlug: 'pk-unknown' }),
      })
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockedNotFound).toHaveBeenCalledTimes(1);
  });

  it('renders DiscoveryUnavailable in widget mode with retry and no links when the Tenant is inactive', async () => {
    mockedFetchTenantProfile.mockResolvedValueOnce({
      ok: false,
      status: 403,
      message: 'Cơ sở hiện chưa sẵn sàng hoạt động.',
    });

    const element = await TenantWidgetPage({
      params: Promise.resolve({ tenantSlug: 'pk-suspended' }),
    });
    const { container } = render(element);

    expect(container.querySelector('[data-recovery-mode="widget"]')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Không thể hiển thị tiện ích đặt lịch' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Cơ sở hiện chưa sẵn sàng hoạt động.');
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-widget-shell')).not.toBeInTheDocument();
  });

  it('never leaks widgetSecretKey or localStorage tokens in client widget files', () => {
    const shellSource = readProjectSource('src/features/widget/widget-shell.tsx');
    const closureSource = readProjectSource('src/features/widget/widget-session-closure.ts');
    const protocolSource = readProjectSource('src/features/widget/widget-protocol.ts');
    const bffClientSource = readProjectSource('src/features/widget/widget-bff-client.ts');

    for (const source of [shellSource, closureSource, protocolSource, bffClientSource]) {
      expect(source).not.toContain('widgetSecretKey');
      expect(source).not.toContain('WIDGET_TENANTS_CONFIG');
      expect(source).not.toContain('localStorage');
      expect(source).not.toContain('sessionStorage');
    }
  });
});
