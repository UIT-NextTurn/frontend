import type { Metadata } from 'next';

import { authorizeCounterPortal } from '@/features/counter/counter-portal-shell';
import { CounterQrStandScreen } from '@/features/counter/counter-qr-stand-screen';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

export const metadata: Metadata = {
  title: 'Màn hình QR — NextTurn',
};

export interface CounterQrStandRouteProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Display-only Reception Point QR tablet stand (`/<tenantSlug>/counter/qr`).
 */
export default async function CounterQrStandPage({ params }: CounterQrStandRouteProps) {
  const { tenantSlug } = await params;
  const authorization = await authorizeCounterPortal({ tenantSlug });

  if (!authorization.authorized) {
    return authorization.deniedView;
  }

  const profileResult = await fetchTenantProfile(tenantSlug);
  const tenantName = profileResult.ok ? profileResult.profile.tenantName : tenantSlug;

  return (
    <CounterQrStandScreen
      tenantSlug={tenantSlug}
      tenantCode={authorization.tenantCode}
      userId={authorization.session.userId}
      tenantName={tenantName}
    />
  );
}
