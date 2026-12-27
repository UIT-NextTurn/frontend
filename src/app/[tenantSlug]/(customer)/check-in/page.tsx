import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CheckInLandingShell } from '@/features/check-in/check-in-landing-shell';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Check-in tại điểm tiếp đón',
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
    return (
      <DiscoveryUnavailable
        surface="customer"
        status={profileResult.status}
        message={profileResult.message}
        eyebrow="Check-in tại điểm tiếp đón"
        title="Không thể mở trang check-in"
        description="Kết nối tới cơ sở đang tạm gián đoạn. Bạn có thể thử tải lại ngay tại trang này mà không cần quét lại mã QR."
      />
    );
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
