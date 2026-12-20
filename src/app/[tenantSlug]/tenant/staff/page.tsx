import type { Metadata } from 'next';
import { Suspense } from 'react';

import { StaffDirectoryScreen } from '@/features/tenant-admin/staff/staff-directory-screen';

export const metadata: Metadata = {
  title: 'Nhân sự — NextTurn',
};

export interface TenantStaffPageProps {
  params: Promise<{ tenantSlug: string }>;
}

export default async function TenantStaffPage({ params }: TenantStaffPageProps) {
  const { tenantSlug } = await params;
  return (
    <Suspense
      fallback={<div className="p-6 text-sm text-nt-ink-muted">Đang tải danh sách nhân sự…</div>}
    >
      <StaffDirectoryScreen tenantSlug={tenantSlug} />
    </Suspense>
  );
}
