import { render, screen } from '@testing-library/react';

import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

import AppointmentLookupPage, { metadata } from './page';

jest.mock('@/features/discovery/tenant-profile', () => ({
  fetchTenantProfile: jest.fn(),
}));

jest.mock('@/features/appointments/appointment-lookup-experience', () => ({
  AppointmentLookupExperience: ({ tenantSlug }: { tenantSlug: string }) => (
    <div data-testid="lookup-experience">{tenantSlug}</div>
  ),
}));

const mockFetchTenantProfile = jest.mocked(fetchTenantProfile);

describe('/[tenantSlug]/appointments/lookup', () => {
  afterEach(() => {
    mockFetchTenantProfile.mockReset();
  });

  it('opts the recovery route out of the Referer header', () => {
    expect(metadata.referrer).toBe('no-referrer');
    expect(metadata.title).toBe('Tra cứu lịch hẹn — NextTurn');
  });

  it('mounts the standalone lookup experience inside CustomerWebShell for the route Tenant', async () => {
    mockFetchTenantProfile.mockResolvedValue({
      ok: true,
      profile: { tenantCode: 'pk-alpha', tenantName: 'Phòng khám Alpha' },
    });

    const ui = await AppointmentLookupPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(screen.getByTestId('lookup-experience')).toHaveTextContent('pk-alpha');
    expect(screen.getByRole('link', { name: 'Phòng khám Alpha' })).toHaveAttribute(
      'href',
      '/pk-alpha'
    );
    expect(screen.getByRole('navigation', { name: 'Điều hướng khách hàng' })).toBeInTheDocument();
  });
});
