import type { Metadata } from 'next';
import { Suspense } from 'react';

import { CardListSkeleton, KpiGridSkeleton } from '@/components/ui/skeleton';
import { TenantAnalyticsScreen } from '@/features/tenant-admin/analytics/analytics-screen';
import {
  getTenantAdminPageHeaderProps,
  TenantAdminPageFrame,
} from '@/features/tenant-admin/components/tenant-admin-page-frame';
import { resolveTenantTimeZone } from '@/lib/bff/tenant-timezone';

export const metadata: Metadata = {
  title: 'Phân tích và báo cáo',
};

export interface TenantAnalyticsPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Tenant Administrator Analytics and reports page at `/<tenantSlug>/tenant/analytics`.
 * Authorization is enforced by `TenantAdminLayout`.
 */
export default async function TenantAnalyticsPage({ params }: TenantAnalyticsPageProps) {
  const { tenantSlug } = await params;
  const headerProps = await getTenantAdminPageHeaderProps(tenantSlug);
  const tenantTimeZone = await resolveTenantTimeZone(headerProps.tenantCode);

  return (
    <TenantAdminPageFrame title="Phân tích và báo cáo" {...headerProps}>
      <Suspense
        fallback={
          <div className="space-y-5">
            <KpiGridSkeleton count={4} columns={4} label="Đang tải dữ liệu phân tích…" />
            <CardListSkeleton count={2} columns={2} itemHeightClassName="h-44" decorative />
          </div>
        }
      >
        <TenantAnalyticsScreen tenantSlug={tenantSlug} tenantTimeZone={tenantTimeZone} />
      </Suspense>
    </TenantAdminPageFrame>
  );
}
