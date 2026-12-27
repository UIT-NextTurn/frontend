import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { computePortalDestination } from '@/features/auth/auth-session.schema';
import { PortalAccessDenied } from '@/features/auth/portal-guard-view';
import { PlatformGovernanceShell } from '@/features/platform/platform-governance-shell';
import { buildLoginRedirectUrl } from '@/lib/auth/login-redirect';
import {
  getServerSession,
  resolveCurrentRequestPath,
  resolveResumeRedirectIfRefreshable,
} from '@/lib/auth/session-cookies';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: {
    default: 'Quản trị viên nền tảng',
    template: '%s — NextTurn',
  },
};

interface AdminConsoleLayoutProps {
  children: ReactNode;
}

/**
 * Authenticated Platform Governance console layout wrapping `/admin`,
 * `/admin/tenants`, and `/admin/quotas` without affecting `/admin/login`.
 */
export default async function AdminConsoleLayout({ children }: AdminConsoleLayoutProps) {
  const session = await getServerSession();

  if (!session) {
    const currentPath = await resolveCurrentRequestPath('/admin');
    const resumeUrl = await resolveResumeRedirectIfRefreshable(currentPath);
    redirect(
      resumeUrl ??
        buildLoginRedirectUrl({
          portal: 'admin',
          reason: 'expired',
          nextPath: currentPath,
        })
    );
  }

  if (session.primaryRole !== 'SUPERADMIN') {
    const authorizedPortal = computePortalDestination(session.primaryRole, session.tenantCode);
    return (
      <PortalAccessDenied
        authorizedPortal={authorizedPortal}
        message="Cổng Quản trị viên nền tảng chỉ dành cho tài khoản Quản trị viên nền tảng."
        theme="platform"
      />
    );
  }

  return (
    <PlatformGovernanceShell adminName={session.fullName} adminEmail={session.email}>
      {children}
    </PlatformGovernanceShell>
  );
}
