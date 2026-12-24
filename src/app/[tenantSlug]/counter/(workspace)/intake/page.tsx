import type { Metadata } from 'next';

import { authorizeCounterPortal } from '@/features/counter/counter-portal-shell';
import { CounterIntakeScreen } from '@/features/counter/counter-intake-screen';

export const metadata: Metadata = {
  title: 'Tiếp nhận tại quầy — NextTurn',
};

export interface CounterIntakeRouteProps {
  params: Promise<{ tenantSlug: string }>;
}

export default async function CounterIntakePage({ params }: CounterIntakeRouteProps) {
  const { tenantSlug } = await params;
  const authorization = await authorizeCounterPortal({ tenantSlug });

  if (!authorization.authorized) {
    return authorization.deniedView;
  }

  return (
    <CounterIntakeScreen
      tenantSlug={tenantSlug}
      tenantCode={authorization.tenantCode}
      userId={authorization.session.userId}
    />
  );
}
