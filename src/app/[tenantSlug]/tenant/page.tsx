import type { Metadata } from 'next';

import {
  getTenantAdminPageHeaderProps,
  TenantAdminPageFrame,
} from '@/features/tenant-admin/components/tenant-admin-page-frame';
import { TenantAdminOverviewScreen } from '@/features/tenant-admin/overview/overview-screen';

export const metadata: Metadata = {
  title: 'Quản trị viên cơ sở',
};

export interface TenantRouteProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Tenant Administrator Live Operations Overview at `/<tenantSlug>/tenant`.
 * Authorization is enforced by `TenantAdminLayout`.
 */
export default async function TenantAdminPage({ params }: TenantRouteProps) {
  const { tenantSlug } = await params;
  const headerProps = await getTenantAdminPageHeaderProps(tenantSlug);

  return (
    <TenantAdminPageFrame title="Tổng quan cơ sở" {...headerProps}>
      <TenantAdminOverviewScreen tenantSlug={tenantSlug} />
    </TenantAdminPageFrame>
  );
}
