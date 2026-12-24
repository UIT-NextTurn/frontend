import type { Metadata } from 'next';

import { CustomerWebShell } from '@/features/customer/customer-web-shell';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';
import { FeedbackExperience } from '@/features/feedback/feedback-experience';
import { resolveTenantBranding } from '@/lib/tenant/branding';

export const metadata: Metadata = {
  title: 'Đánh giá trải nghiệm — NextTurn',
  referrer: 'no-referrer',
};

export interface FeedbackRouteProps {
  params: Promise<{ tenantSlug: string; token: string }>;
}

/**
 * Customer Feedback route. The one-time token lives in the URL path, so the
 * page opts out of the Referer header entirely.
 */
export default async function FeedbackPage({ params }: FeedbackRouteProps) {
  const { tenantSlug, token } = await params;
  const profileResult = await fetchTenantProfile(tenantSlug);
  const tenantName = profileResult.ok ? profileResult.profile.tenantName : tenantSlug;
  const branding = resolveTenantBranding(tenantSlug);

  return (
    <CustomerWebShell tenantSlug={tenantSlug} tenantName={tenantName} tenantLogo={branding.logo}>
      <FeedbackExperience tenantSlug={tenantSlug} token={token} />
    </CustomerWebShell>
  );
}
