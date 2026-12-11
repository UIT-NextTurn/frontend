import { render, screen } from '@testing-library/react';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import TenantDiscoveryPage from './page';

jest.mock('@/features/discovery/tenant-profile', () => ({
  fetchTenantProfile: jest.fn(),
}));

jest.mock('@/features/discovery/service-discovery-screen', () => ({
  ServiceDiscoveryScreen: ({
    tenantSlug,
    tenantName,
  }: {
    tenantSlug: string;
    tenantName: string;
  }) => (
    <div data-testid="discovery-screen">
      {tenantSlug}:{tenantName}
    </div>
  ),
}));

const mockFetchTenantProfile = jest.mocked(fetchTenantProfile);

describe('/[tenantSlug] service discovery page', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
  });

  it('resolves the verified tenant name and mounts the discovery screen', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await TenantDiscoveryPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(mockFetchTenantProfile).toHaveBeenCalledWith('pk-alpha');
    expect(screen.getByTestId('discovery-screen')).toHaveTextContent('pk-alpha:Phòng khám Alpha');
  });

  it('renders the unavailable state when the tenant cannot be resolved', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập. Vui lòng kiểm tra lại đường dẫn.',
    });

    const ui = await TenantDiscoveryPage({ params: Promise.resolve({ tenantSlug: 'pk-unknown' }) });
    render(ui);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Không thể mở trang đặt lịch' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không tìm thấy cơ sở bạn truy cập. Vui lòng kiểm tra lại đường dẫn.'
    );
    expect(screen.queryByTestId('discovery-screen')).not.toBeInTheDocument();
  });
});
