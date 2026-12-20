import type { Metadata } from 'next';

import { ReceptionPointsScreen } from '@/features/tenant-admin/reception-points/reception-points-screen';

export const metadata: Metadata = {
  title: 'Điểm tiếp đón — NextTurn',
};

export interface TenantReceptionPointsPageProps {
  params: Promise<{ tenantSlug: string }>;
}

export default async function TenantReceptionPointsPage({
  params,
}: TenantReceptionPointsPageProps) {
  const { tenantSlug } = await params;
  return <ReceptionPointsScreen tenantSlug={tenantSlug} />;
}
