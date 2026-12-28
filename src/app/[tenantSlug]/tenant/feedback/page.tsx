import type { Metadata } from 'next';
import { Suspense } from 'react';

import { KpiGridSkeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  getTenantAdminPageHeaderProps,
  TenantAdminPageFrame,
} from '@/features/tenant-admin/components/tenant-admin-page-frame';
import { TenantFeedbackScreen } from '@/features/tenant-admin/feedback/feedback-screen';

export const metadata: Metadata = {
  title: 'Đánh giá trải nghiệm',
};

export interface TenantFeedbackPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Tenant Administrator Customer Feedback monitor page at `/<tenantSlug>/tenant/feedback`.
 * Authorization is enforced by `TenantAdminLayout`.
 */
export default async function TenantFeedbackPage({ params }: TenantFeedbackPageProps) {
  const { tenantSlug } = await params;
  const headerProps = await getTenantAdminPageHeaderProps(tenantSlug);

  return (
    <TenantAdminPageFrame title="Đánh giá trải nghiệm" {...headerProps}>
      <Suspense
        fallback={
          <div className="space-y-5">
            <KpiGridSkeleton count={4} columns={4} label="Đang tải đánh giá trải nghiệm…" />
            <TableSkeleton rows={5} columns={5} decorative />
          </div>
        }
      >
        <TenantFeedbackScreen tenantSlug={tenantSlug} />
      </Suspense>
    </TenantAdminPageFrame>
  );
}
