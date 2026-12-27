import { render, screen } from '@testing-library/react';
import { notFound } from 'next/navigation';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import TenantDiscoveryPage from './page';

jest.mock('next/navigation', () => ({
  notFound: jest.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
  useRouter: () => ({
    refresh: jest.fn(),
  }),
}));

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
const mockNotFound = jest.mocked(notFound);

describe('/[tenantSlug] service discovery page', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
    mockNotFound.mockClear();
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

  it('invokes notFound() when tenant profile resolution returns HTTP 404', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập. Vui lòng kiểm tra lại đường dẫn.',
    });

    await expect(
      TenantDiscoveryPage({ params: Promise.resolve({ tenantSlug: 'pk-unknown' }) })
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it('renders the unavailable state when tenant resolution fails with a non-404 status', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 503,
      message: 'Không thể kết nối đến hệ thống đặt lịch. Vui lòng thử lại sau.',
    });

    const ui = await TenantDiscoveryPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Không thể mở trang khám phá dịch vụ' })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Không thể kết nối đến hệ thống đặt lịch. Vui lòng thử lại sau.'
    );
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang chủ' })).toHaveAttribute('href', '/');
    expect(screen.queryByTestId('discovery-screen')).not.toBeInTheDocument();
  });
});
