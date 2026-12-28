import type { Metadata } from 'next';
import { Suspense } from 'react';

import { FormPaneSkeleton } from '@/components/ui/skeleton';
import {
  getTenantAdminPageHeaderProps,
  TenantAdminPageFrame,
} from '@/features/tenant-admin/components/tenant-admin-page-frame';
import { NotificationsScreen } from '@/features/tenant-admin/notifications/notifications-screen';

export const metadata: Metadata = {
  title: 'Thông báo',
};

export interface TenantNotificationsPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Tenant Administrator notifications page at `/<tenantSlug>/tenant/notifications`.
 * Authorization is enforced by `TenantAdminLayout`.
 */
export default async function TenantNotificationsPage({ params }: TenantNotificationsPageProps) {
  const { tenantSlug } = await params;
  const headerProps = await getTenantAdminPageHeaderProps(tenantSlug);

  return (
    <TenantAdminPageFrame title="Thông báo" {...headerProps}>
      <Suspense fallback={<FormPaneSkeleton fields={4} label="Đang tải thông báo…" />}>
        <NotificationsScreen tenantSlug={tenantSlug} />
      </Suspense>
    </TenantAdminPageFrame>
  );
}
