import { render, screen } from '@testing-library/react';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import AppointmentConfirmationPage, { metadata } from './page';

jest.mock('@/features/discovery/tenant-profile', () => ({
  fetchTenantProfile: jest.fn(),
}));

jest.mock('@/features/appointments/appointment-confirmation-experience', () => ({
  AppointmentConfirmationExperience: ({
    tenantSlug,
    appointmentCode,
    tenantName,
    presentation,
    showCreatedBanner,
  }: {
    tenantSlug: string;
    appointmentCode: string;
    tenantName: string;
    presentation?: string;
    showCreatedBanner: boolean;
  }) => (
    <div data-testid="confirmation-experience">
      {tenantSlug}:{appointmentCode}:{tenantName}:{presentation ?? 'web'}:
      {String(showCreatedBanner)}
    </div>
  ),
}));

const mockFetchTenantProfile = jest.mocked(fetchTenantProfile);

describe('/[tenantSlug]/appointments/[appointmentCode]', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
  });

  it('opts the Appointment code out of the Referer header', () => {
    expect(metadata.referrer).toBe('no-referrer');
    expect(metadata.title).toBe('Lịch hẹn — NextTurn');
  });

  it('resolves the Tenant name server-side and flags the post-create banner', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await AppointmentConfirmationPage({
      params: Promise.resolve({
        tenantSlug: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
      }),
      searchParams: Promise.resolve({ created: '1' }),
    });
    render(ui);

    expect(mockFetchTenantProfile).toHaveBeenCalledWith('pk-alpha');
    expect(screen.getByTestId('confirmation-experience')).toHaveTextContent(
      'pk-alpha:APT-20261211-0007:Phòng khám Alpha:web:true'
    );
    expect(screen.getByRole('navigation', { name: 'Điều hướng khách hàng' })).toBeInTheDocument();
  });

  it('passes presentation="widget" when requested in searchParams without CustomerWebShell chrome', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await AppointmentConfirmationPage({
      params: Promise.resolve({
        tenantSlug: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
      }),
      searchParams: Promise.resolve({ created: '1', presentation: 'widget' }),
    });
    render(ui);

    expect(screen.getByTestId('confirmation-experience')).toHaveTextContent(
      'pk-alpha:APT-20261211-0007:Phòng khám Alpha:widget:true'
    );
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('falls back to the slug when the Tenant profile cannot be resolved', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: false,
      status: 404,
      message: 'Không tìm thấy cơ sở bạn truy cập.',
    });

    const ui = await AppointmentConfirmationPage({
      params: Promise.resolve({ tenantSlug: 'pk-unknown', appointmentCode: 'APT-20261211-0007' }),
    });
    render(ui);

    expect(screen.getByTestId('confirmation-experience')).toHaveTextContent(
      'pk-unknown:APT-20261211-0007:pk-unknown:web:false'
    );
  });
});
