import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CustomerWebShell } from '@/features/customer/customer-web-shell';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { ServiceDiscoveryScreen } from '@/features/discovery/service-discovery-screen';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { resolveTenantBranding } from '@/lib/tenant/branding';

export const metadata: Metadata = {
  title: 'Khám phá dịch vụ',
};

export interface TenantDiscoveryPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Customer Service discovery route. The Tenant name is resolved server-side so
 * the page only renders bookable Services for a verified, active Tenant.
 */
export default async function TenantDiscoveryPage({ params }: TenantDiscoveryPageProps) {
  const { tenantSlug } = await params;
  const profileResult = await fetchTenantProfile(tenantSlug);

  if (!profileResult.ok) {
    if (profileResult.status === 404) {
      notFound();
    }
    return (
      <DiscoveryUnavailable
        surface="customer"
        status={profileResult.status}
        message={profileResult.message}
        eyebrow="Khám phá dịch vụ"
        title="Không thể mở trang khám phá dịch vụ"
        description="Kết nối tới cơ sở đang tạm gián đoạn. Bạn có thể thử tải lại ngay tại trang này hoặc quay về trang chủ."
      />
    );
  }

  const branding = resolveTenantBranding(tenantSlug);

  return (
    <CustomerWebShell
      tenantSlug={tenantSlug}
      tenantName={profileResult.profile.tenantName}
      tenantLogo={branding.logo}
    >
      <ServiceDiscoveryScreen
        tenantSlug={tenantSlug}
        tenantName={profileResult.profile.tenantName}
      />
    </CustomerWebShell>
  );
}
