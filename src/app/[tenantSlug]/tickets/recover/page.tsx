import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { CustomerWebShell } from '@/features/customer/customer-web-shell';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { TicketRecoveryScreen } from '@/features/tickets/ticket-recovery-screen';
import { resolveTenantBranding } from '@/lib/tenant/branding';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tra cứu phiếu thứ tự',
};

export interface TicketRecoverPageProps {
  params: Promise<{ tenantSlug: string }>;
  searchParams?: Promise<{
    customerPhone?: string | string[];
    serviceId?: string | string[];
  }>;
}

function normalizeSearchParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') {
    return value.trim() || undefined;
  }
  if (Array.isArray(value)) {
    return value[0]?.trim() || undefined;
  }
  return undefined;
}

/**
 * Queue Ticket recovery page (`/<tenantSlug>/tickets/recover`).
 */
export default async function TicketRecoverPage({ params, searchParams }: TicketRecoverPageProps) {
  const { tenantSlug } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const initialPhone = normalizeSearchParam(resolvedSearchParams.customerPhone);
  const initialServiceId = normalizeSearchParam(resolvedSearchParams.serviceId);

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
        eyebrow="Tra cứu phiếu thứ tự"
        title="Không thể mở trang tra cứu phiếu"
        description="Kết nối tới cơ sở đang tạm gián đoạn. Bạn có thể thử tải lại ngay tại trang này để tiếp tục tra cứu."
      />
    );
  }

  const branding = resolveTenantBranding(profileResult.profile.tenantCode);

  return (
    <CustomerWebShell
      tenantSlug={profileResult.profile.tenantCode}
      tenantName={profileResult.profile.tenantName}
      tenantLogo={branding.logo}
    >
      <TicketRecoveryScreen
        tenantSlug={profileResult.profile.tenantCode}
        tenantName={profileResult.profile.tenantName}
        initialPhone={initialPhone}
        initialServiceId={initialServiceId}
      />
    </CustomerWebShell>
  );
}
