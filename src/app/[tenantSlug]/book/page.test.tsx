import { render, screen } from '@testing-library/react';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import TenantBookingPage from './page';

jest.mock('@/features/discovery/tenant-profile', () => ({
  fetchTenantProfile: jest.fn(),
}));

jest.mock('@/features/booking/appointment-booking-screen', () => ({
  AppointmentBookingScreen: ({
    tenantSlug,
    tenantName,
    initialServiceId,
  }: {
    tenantSlug: string;
    tenantName: string;
    initialServiceId?: string;
  }) => (
    <div data-testid="booking-screen">
      {tenantSlug}:{tenantName}:{initialServiceId ?? 'none'}
    </div>
  ),
}));

const mockFetchTenantProfile = jest.mocked(fetchTenantProfile);

describe('/[tenantSlug]/book page', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
  });

  it('resolves tenant profile and forwards optional serviceId search param', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await TenantBookingPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      searchParams: Promise.resolve({ serviceId: 'svc-1' }),
    });
    render(ui);

    expect(screen.getByTestId('booking-screen')).toHaveTextContent(
      'pk-alpha:Phòng khám Alpha:svc-1'
    );
  });

  it('renders unavailable view when tenant lookup fails', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập.',
    });

    const ui = await TenantBookingPage({
      params: Promise.resolve({ tenantSlug: 'pk-unknown' }),
      searchParams: Promise.resolve({}),
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Không tìm thấy cơ sở bạn truy cập.');
  });
});
