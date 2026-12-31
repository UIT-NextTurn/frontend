import type { Metadata } from 'next';
import { Suspense } from 'react';

import { TableSkeleton } from '@/components/ui/skeleton';
import { getTenantAdminPageHeaderProps } from '@/features/tenant-admin/components/tenant-admin-page-frame';
import { getTenantTodayIso } from '@/features/tenant-admin/schedule/schedule.schema';
import { ShiftScheduleScreen } from '@/features/tenant-admin/schedule/shift-schedule-screen';
import { resolveTenantTimeZone } from '@/lib/bff/tenant-timezone';

export const metadata: Metadata = {
  title: 'Lịch ca làm việc',
};

export interface TenantSchedulePageProps {
  params: Promise<{ tenantSlug: string }>;
}

export default async function TenantSchedulePage({ params }: TenantSchedulePageProps) {
  const { tenantSlug } = await params;
  const headerProps = await getTenantAdminPageHeaderProps(tenantSlug);
  const tenantTimeZone = await resolveTenantTimeZone(headerProps.tenantCode);
  const initialTodayIso = getTenantTodayIso(tenantTimeZone);

  return (
    <Suspense
      fallback={
        <div className="p-6">
          <TableSkeleton rows={5} columns={8} label="Đang tải lịch ca làm việc…" />
        </div>
      }
    >
      <ShiftScheduleScreen tenantSlug={tenantSlug} initialTodayIso={initialTodayIso} />
    </Suspense>
  );
}
