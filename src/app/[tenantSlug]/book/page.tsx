import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { AppointmentBookingScreen } from '@/features/booking/appointment-booking-screen';
import { CustomerWebShell } from '@/features/customer/customer-web-shell';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { resolveTenantBranding } from '@/lib/tenant/branding';

export const metadata: Metadata = {
  title: 'Đặt lịch hẹn',
};

export interface TenantBookingPageProps {
  params: Promise<{ tenantSlug: string }>;
  searchParams: Promise<{ serviceId?: string | string[] }>;
}

/**
 * Customer Appointment booking route (`/<tenantSlug>/book`). Resolves the
 * verified Tenant name server-side and mounts the reusable three-step flow.
 */
export default async function TenantBookingPage({ params, searchParams }: TenantBookingPageProps) {
  const { tenantSlug } = await params;
  const resolvedSearchParams = await searchParams;
  const rawServiceId = resolvedSearchParams.serviceId;
  const initialServiceId =
    typeof rawServiceId === 'string'
      ? rawServiceId.trim() || undefined
      : Array.isArray(rawServiceId)
        ? rawServiceId[0]?.trim() || undefined
        : undefined;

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
        eyebrow="Đặt lịch hẹn"
        title="Không thể mở trang đặt lịch"
        description="Kết nối tới cơ sở đang tạm gián đoạn. Bạn có thể thử tải lại ngay tại trang này mà không mất đường dẫn đặt lịch."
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
      <AppointmentBookingScreen
        tenantSlug={tenantSlug}
        tenantName={profileResult.profile.tenantName}
        initialServiceId={initialServiceId}
      />
    </CustomerWebShell>
  );
}
