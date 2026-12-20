import type { Metadata } from 'next';

import { IdpSettingsScreen } from '@/features/tenant-admin/sso/idp-settings-screen';

export const metadata: Metadata = {
  title: 'Đăng nhập doanh nghiệp — NextTurn',
};

export interface TenantSsoPageProps {
  params: Promise<{ tenantSlug: string }>;
}

export default async function TenantSsoPage({ params }: TenantSsoPageProps) {
  const { tenantSlug } = await params;
  return <IdpSettingsScreen tenantSlug={tenantSlug} />;
}
