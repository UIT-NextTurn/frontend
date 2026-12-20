import type { ReactNode } from 'react';

import { authorizeCounterPortal } from '@/features/counter/counter-portal-shell';
import { CounterShell } from '@/features/counter/counter-shell';

export interface CounterLayoutProps {
  params: Promise<{ tenantSlug: string }>;
  children: ReactNode;
}

/**
 * Server-guarded Operational layout for all Counter Staff routes under
 * `/<tenantSlug>/counter/*`.
 */
export default async function CounterLayout({ params, children }: CounterLayoutProps) {
  const { tenantSlug } = await params;
  const authorization = await authorizeCounterPortal({ tenantSlug });

  if (!authorization.authorized) {
    return authorization.deniedView;
  }

  const { session, tenantCode } = authorization;

  return (
    <CounterShell
      tenantSlug={tenantSlug}
      tenantCode={tenantCode}
      fullName={session.fullName}
      email={session.email}
    >
      {children}
    </CounterShell>
  );
}
