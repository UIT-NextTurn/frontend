import type { Metadata } from 'next';
import { Suspense } from 'react';

import { TableSkeleton } from '@/components/ui/skeleton';
import { ServiceCatalogScreen } from '@/features/tenant-admin/services/service-catalog-screen';

export const metadata: Metadata = {
  title: 'Danh mục dịch vụ — NextTurn',
};

export interface TenantServicesPageProps {
  params: Promise<{ tenantSlug: string }>;
}

export default async function TenantServicesPage({ params }: TenantServicesPageProps) {
  const { tenantSlug } = await params;

  return (
    <Suspense
      fallback={
        <div className="p-6">
          <TableSkeleton rows={6} columns={6} label="Đang tải danh mục dịch vụ…" />
        </div>
      }
    >
      <ServiceCatalogScreen tenantSlug={tenantSlug} />
    </Suspense>
  );
}
