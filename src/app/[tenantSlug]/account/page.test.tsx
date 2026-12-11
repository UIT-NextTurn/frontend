import { render, screen } from '@testing-library/react';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import TenantAccountPage from './page';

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

describe('/[tenantSlug]/account page', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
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

  it('renders the unavailable view when the Tenant lookup fails', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập.',
    });

    const ui = await TenantAccountPage({
      params: Promise.resolve({ tenantSlug: 'pk-unknown' }),
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Không tìm thấy cơ sở bạn truy cập.');
  });
});
