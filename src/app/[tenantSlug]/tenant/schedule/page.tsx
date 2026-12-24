import type { Metadata } from 'next';
import { Suspense } from 'react';

import { TableSkeleton } from '@/components/ui/skeleton';
import { getTenantTodayIso } from '@/features/tenant-admin/schedule/schedule.schema';
import { ShiftScheduleScreen } from '@/features/tenant-admin/schedule/shift-schedule-screen';

export const metadata: Metadata = {
  title: 'Lịch ca làm việc — NextTurn',
};

export interface TenantSchedulePageProps {
  params: Promise<{ tenantSlug: string }>;
}

export default async function TenantSchedulePage({ params }: TenantSchedulePageProps) {
  const { tenantSlug } = await params;
  const initialTodayIso = getTenantTodayIso();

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
