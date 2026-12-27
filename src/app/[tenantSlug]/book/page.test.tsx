import { render, screen } from '@testing-library/react';
import { notFound } from 'next/navigation';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import TenantBookingPage from './page';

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
const mockNotFound = jest.mocked(notFound);

describe('/[tenantSlug]/book page', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
    mockNotFound.mockClear();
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

  it('invokes notFound() when tenant lookup returns HTTP 404', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập.',
    });

    await expect(
      TenantBookingPage({
        params: Promise.resolve({ tenantSlug: 'pk-unknown' }),
        searchParams: Promise.resolve({}),
      })
    ).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mockNotFound).toHaveBeenCalledTimes(1);
  });

  it('renders unavailable view when tenant lookup fails with a non-404 error', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 503,
      message: 'Không thể kết nối đến hệ thống đặt lịch.',
    });

    const ui = await TenantBookingPage({
      params: Promise.resolve({ tenantSlug: 'pk-alpha' }),
      searchParams: Promise.resolve({}),
    });
    render(ui);

    expect(screen.getByRole('alert')).toHaveTextContent('Không thể kết nối đến hệ thống đặt lịch.');
  });
});
