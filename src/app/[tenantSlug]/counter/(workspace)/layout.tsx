import type { ReactNode } from 'react';

import { authorizeCounterPortal } from '@/features/counter/counter-portal-shell';
import { CounterShell } from '@/features/counter/counter-shell';

export interface CounterWorkspaceLayoutProps {
  params: Promise<{ tenantSlug: string }>;
  children: ReactNode;
}

/**
 * Staff workspace layout wrapping `/<tenantSlug>/counter`,
 * `/<tenantSlug>/counter/intake`, and `/<tenantSlug>/counter/qr` inside the
 * Operational `CounterShell` navigation rail.
 */
export default async function CounterWorkspaceLayout({
  params,
  children,
}: CounterWorkspaceLayoutProps) {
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
      primaryRole={session.primaryRole}
    >
      {children}
    </CounterShell>
  );
}
