import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { AccountScreen } from '@/features/account/account-screen';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

export const metadata: Metadata = {
  title: 'Tài khoản khách hàng — NextTurn',
  referrer: 'no-referrer',
};

export interface TenantAccountPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Customer account route (`/<tenantSlug>/account`). The Tenant display name is
 * resolved server-side; the device ledger, Customer session, and Email OTP
 * recovery all stay inside the client screen scoped to the active Tenant.
 */
export default async function TenantAccountPage({ params }: TenantAccountPageProps) {
  const { tenantSlug } = await params;
  const profileResult = await fetchTenantProfile(tenantSlug);

  if (!profileResult.ok) {
    if (profileResult.status === 404) {
      notFound();
    }
    return <DiscoveryUnavailable message={profileResult.message} />;
  }

  return <AccountScreen tenantSlug={tenantSlug} tenantName={profileResult.profile.tenantName} />;
}
