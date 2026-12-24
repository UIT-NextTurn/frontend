import type { Metadata } from 'next';

import { authorizeCounterPortal } from '@/features/counter/counter-portal-shell';
import { CounterQrStandScreen } from '@/features/counter/counter-qr-stand-screen';
import { fetchTenantProfile } from '@/features/discovery/tenant-profile';

export const metadata: Metadata = {
  title: 'Màn hình hiển thị QR — NextTurn',
};

export interface CounterQrKioskStandRouteProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Standalone customer-facing Reception Point QR tablet stand
 * (`/<tenantSlug>/counter/qr/stand`). Mounted outside `CounterShell` so waiting
 * customers never see staff navigation, staff identity, or logout controls.
 */
export default async function CounterQrKioskStandPage({ params }: CounterQrKioskStandRouteProps) {
  const { tenantSlug } = await params;
  const authorization = await authorizeCounterPortal({ tenantSlug });

  if (!authorization.authorized) {
    return authorization.deniedView;
  }

  const profileResult = await fetchTenantProfile(tenantSlug);
  const tenantName = profileResult.ok ? profileResult.profile.tenantName : '';

  return (
    <CounterQrStandScreen
      tenantSlug={tenantSlug}
      tenantCode={authorization.tenantCode}
      userId={authorization.session.userId}
      tenantName={tenantName}
      presentationMode="kiosk"
    />
  );
}
