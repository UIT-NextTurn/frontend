import { render, screen } from '@testing-library/react';

import AppointmentLookupPage, { metadata } from './page';

jest.mock('@/features/appointments/appointment-lookup-experience', () => ({
  AppointmentLookupExperience: ({ tenantSlug }: { tenantSlug: string }) => (
    <div data-testid="lookup-experience">{tenantSlug}</div>
  ),
}));

describe('/[tenantSlug]/appointments/lookup', () => {
  it('opts the recovery route out of the Referer header', () => {
    expect(metadata.referrer).toBe('no-referrer');
    expect(metadata.title).toBe('Tra cứu lịch hẹn — NextTurn');
  });

  it('mounts the standalone lookup experience for the route Tenant', async () => {
    const ui = await AppointmentLookupPage({ params: Promise.resolve({ tenantSlug: 'pk-alpha' }) });
    render(ui);

    expect(screen.getByTestId('lookup-experience')).toHaveTextContent('pk-alpha');
  });
});
