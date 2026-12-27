import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { CustomerWebShell } from '@/features/customer/customer-web-shell';
import { DiscoveryUnavailable } from '@/features/discovery/discovery-unavailable';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { PerforatedTicketView } from '@/features/tickets/perforated-ticket-view';
import { fetchInitialPublicTicket } from '@/features/tickets/public-ticket-snapshot';
import { resolveTenantBranding } from '@/lib/tenant/branding';

export const dynamic = 'force-dynamic';

interface PublicTicketPageProps {
  params: Promise<{ tenantSlug: string; code: string }>;
}

export async function generateMetadata({ params }: PublicTicketPageProps): Promise<Metadata> {
  const { code } = await params;
  let decodedCode = code;
  try {
    decodedCode = decodeURIComponent(code);
  } catch {
    decodedCode = code;
  }
  const normalizedCode = decodedCode.trim();

  return {
    title: normalizedCode ? `Phiếu thứ tự ${normalizedCode}` : 'Theo dõi phiếu thứ tự',
  };
}

/**
 * Perforated digital Queue Ticket tracker (`/<tenantSlug>/tickets/[code]`).
 */
export default async function PublicTicketPage({ params }: PublicTicketPageProps) {
  const { tenantSlug, code } = await params;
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
        eyebrow="Theo dõi phiếu thứ tự"
        title="Không thể mở trang theo dõi phiếu"
        description="Kết nối tới cơ sở đang tạm gián đoạn. Bạn có thể thử tải lại ngay tại trang này mà không mất mã phiếu."
      />
    );
  }

  const branding = resolveTenantBranding(profileResult.profile.tenantCode);
  const ticketResult = await fetchInitialPublicTicket(profileResult.profile.tenantCode, code);
  if (!ticketResult.ok) {
    return (
      <CustomerWebShell
        tenantSlug={profileResult.profile.tenantCode}
        tenantName={profileResult.profile.tenantName}
        tenantLogo={branding.logo}
      >
        <div className="flex min-h-screen items-center justify-center bg-nt-customer-canvas px-4 py-10 text-nt-ink">
          <div className="w-full max-w-md space-y-4 rounded-nt-pane border border-nt-rule bg-nt-customer-card p-6 text-center">
            <h1 className="text-xl font-bold text-nt-ink">Không tìm thấy phiếu thứ tự</h1>
            <p className="text-sm text-nt-ink-muted">{ticketResult.message}</p>
            <div className="flex flex-col gap-2 pt-2">
              <Link
                href={`/${encodeURIComponent(profileResult.profile.tenantCode)}/tickets/recover`}
                className="inline-flex min-h-12 items-center justify-center rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast"
              >
                Tra cứu phiếu của bạn
              </Link>
              <Link
                href={`/${encodeURIComponent(profileResult.profile.tenantCode)}`}
                className="inline-flex min-h-11 items-center justify-center text-sm font-medium text-nt-ink-muted hover:text-nt-ink"
              >
                Về trang cơ sở
              </Link>
            </div>
          </div>
        </div>
      </CustomerWebShell>
    );
  }

  return (
    <CustomerWebShell
      tenantSlug={profileResult.profile.tenantCode}
      tenantName={profileResult.profile.tenantName}
      tenantLogo={branding.logo}
    >
      <PerforatedTicketView
        tenantSlug={profileResult.profile.tenantCode}
        tenantName={profileResult.profile.tenantName}
        initialTicket={ticketResult.ticket}
      />
    </CustomerWebShell>
  );
}
