import type { Metadata } from 'next';

import { AppointmentLookupExperience } from '@/features/appointments/appointment-lookup-experience';
import { CustomerWebShell } from '@/features/customer/customer-web-shell';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { resolveTenantBranding } from '@/lib/tenant/branding';

export const metadata: Metadata = {
  title: 'Tra cứu lịch hẹn — NextTurn',
  referrer: 'no-referrer',
};

export interface AppointmentLookupPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Standalone Appointment recovery route using `Mã lịch hẹn` plus
 * `Số điện thoại`. The form posts the phone in the request body only.
 */
export default async function AppointmentLookupPage({ params }: AppointmentLookupPageProps) {
  const { tenantSlug } = await params;
  const profileResult = await fetchTenantProfile(tenantSlug);
  const tenantName = profileResult.ok ? profileResult.profile.tenantName : tenantSlug;
  const branding = resolveTenantBranding(tenantSlug);

  return (
    <CustomerWebShell tenantSlug={tenantSlug} tenantName={tenantName} tenantLogo={branding.logo}>
      <AppointmentLookupExperience tenantSlug={tenantSlug} />
    </CustomerWebShell>
  );
}
