import { render, screen } from '@testing-library/react';
import { notFound } from 'next/navigation';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import TenantAccountPage from './page';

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

jest.mock('@/features/account/account-screen', () => ({
  AccountScreen: ({ tenantSlug, tenantName }: { tenantSlug: string; tenantName: string }) => (
    <div data-testid="account-screen">
      {tenantSlug}:{tenantName}
    </div>
  ),
}));

const mockFetchTenantProfile = jest.mocked(fetchTenantProfile);
const mockNotFound = jest.mocked(notFound);

describe('/[tenantSlug]/account page', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
    mockNotFound.mockClear();
  });

  it('resolves the Tenant profile and mounts the account screen', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await TenantAccountPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    render(ui);

    expect(screen.getByTestId('account-screen')).toHaveTextContent('pk-alpha:Phòng khám Alpha');
  });

  it('invokes notFound() when the Tenant lookup returns HTTP 404', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập.',
    });

    await expect(
      TenantAccountPage({
        params: Promise.resolve({ tenantSlug: 'pk-unknown' }),
      })
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it('renders the unavailable view when the Tenant lookup fails with a non-404 error', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 503,
      message: 'Không thể kết nối đến hệ thống đặt lịch.',
    });

    const ui = await TenantAccountPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Không thể kết nối đến hệ thống đặt lịch.');
  });
});
