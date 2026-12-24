import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CheckInLandingShell } from '@/features/check-in/check-in-landing-shell';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Check-in tại điểm tiếp đón — NextTurn',
};

interface CheckInPageProps {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ token?: string; serviceId?: string }>;
}

/**
 * Mobile Reception Point QR check-in landing page (`/<tenantSlug>/check-in`).
 */
export default async function CheckInPage({ params, searchParams }: CheckInPageProps) {
  const { tenantSlug } = await params;
  const resolvedSearchParams = await searchParams;
  const profileResult = await fetchTenantProfile(tenantSlug);

  if (!profileResult.ok) {
    if (profileResult.status === 404) {
      notFound();
    }
    return <DiscoveryUnavailable message={profileResult.message} />;
  }

  return (
    <CheckInLandingShell
      tenantSlug={profileResult.profile.tenantCode}
      tenantName={profileResult.profile.tenantName}
      initialToken={resolvedSearchParams.token ?? ''}
      initialServiceId={resolvedSearchParams.serviceId ?? ''}
    />
  );
}
