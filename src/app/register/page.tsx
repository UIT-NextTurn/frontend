import type { Metadata } from 'next';

import { TenantRegistrationScreen } from '@/features/platform/tenant-registration-screen';

export const metadata: Metadata = {
  title: 'Đăng ký cơ sở — NextTurn',
};

export default function RegisterPage() {
  return <TenantRegistrationScreen />;
}
