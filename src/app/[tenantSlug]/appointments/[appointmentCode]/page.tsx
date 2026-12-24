import type { Metadata } from 'next';

import { AppointmentConfirmationExperience } from '@/features/appointments/appointment-confirmation-experience';
import type { AppointmentPresentation } from '@/features/appointments/appointment.schema';
import { CustomerWebShell } from '@/features/customer/customer-web-shell';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { resolveTenantBranding } from '@/lib/tenant/branding';

export const metadata: Metadata = {
  title: 'Lịch hẹn — NextTurn',
  referrer: 'no-referrer',
};

export interface AppointmentConfirmationPageProps {
  params: Promise<{ tenantSlug: string; appointmentCode: string }>;
  searchParams?: Promise<{
    created?: string | string[];
    presentation?: string | string[];
  }>;
}

function resolveCreatedFlag(created: string | string[] | undefined): boolean {
  if (Array.isArray(created)) {
    return created.includes('1');
  }
  return created === '1';
}

function resolvePresentation(presentation: string | string[] | undefined): AppointmentPresentation {
  const value = Array.isArray(presentation) ? presentation[0] : presentation;
  return value === 'widget' ? 'widget' : 'web';
}

/**
 * Appointment confirmation route. The code lives in the URL path, so the page
 * opts out of the Referer header and resolves only the Tenant display name
 * server-side; every other field arrives through the BFF for the current
 * session or lookup attestation.
 */
export default async function AppointmentConfirmationPage({
  params,
  searchParams,
}: AppointmentConfirmationPageProps) {
  const { tenantSlug, appointmentCode } = await params;
  const resolvedSearchParams = await searchParams;
  const profileResult = await fetchTenantProfile(tenantSlug);
  const tenantName = profileResult.ok ? profileResult.profile.tenantName : tenantSlug;
  const presentation = resolvePresentation(resolvedSearchParams?.presentation);

  const experience = (
    <AppointmentConfirmationExperience
      tenantSlug={tenantSlug}
      appointmentCode={appointmentCode}
      tenantName={tenantName}
      presentation={presentation}
      showCreatedBanner={resolveCreatedFlag(resolvedSearchParams?.created)}
    />
  );

  if (presentation === 'widget') {
    return experience;
  }

  const branding = resolveTenantBranding(tenantSlug);

  return (
    <CustomerWebShell tenantSlug={tenantSlug} tenantName={tenantName} tenantLogo={branding.logo}>
      {experience}
    </CustomerWebShell>
  );
}
