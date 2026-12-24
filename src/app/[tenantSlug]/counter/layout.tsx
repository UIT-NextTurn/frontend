import type { ReactNode } from 'react';

import { authorizeCounterPortal } from '@/features/counter/counter-portal-shell';

export interface CounterLayoutProps {
  params: Promise<{ tenantSlug: string }>;
  children: ReactNode;
}

/**
 * Server-guarded authentication layout for all Counter routes under
 * `/<tenantSlug>/counter/*`, including both staff workspace routes and the
 * standalone Reception Point QR stand route.
 */
export default async function CounterLayout({ params, children }: CounterLayoutProps) {
  const { tenantSlug } = await params;
  const authorization = await authorizeCounterPortal({ tenantSlug });

  if (!authorization.authorized) {
    return authorization.deniedView;
  }

  return <>{children}</>;
}
