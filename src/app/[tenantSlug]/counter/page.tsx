import type { Metadata } from 'next';

import { CounterConsole } from '@/features/counter/counter-console';
import { authorizeCounterPortal } from '@/features/counter/counter-portal-shell';

export const metadata: Metadata = {
  title: 'Nhân viên quầy — NextTurn',
};

export interface CounterRouteProps {
  params: Promise<{ tenantSlug: string }>;
}

export default async function CounterStaffPage({ params }: CounterRouteProps) {
  const { tenantSlug } = await params;
  const authorization = await authorizeCounterPortal({ tenantSlug });

  if (!authorization.authorized) {
    return authorization.deniedView;
  }

  return (
    <CounterConsole tenantCode={authorization.tenantCode} userId={authorization.session.userId} />
  );
}
