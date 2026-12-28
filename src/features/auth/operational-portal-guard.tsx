import 'server-only';

import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import {
  type AuthUserSummary,
  type StaffRole,
  computePortalDestination,
} from '@/features/auth/auth-session.schema';
import { PortalAccessDenied } from '@/features/auth/portal-guard-view';
import { buildLoginRedirectUrl } from '@/lib/auth/login-redirect';
import {
  getServerSession,
  resolveCurrentRequestPath,
  resolveResumeRedirectIfRefreshable,
} from '@/lib/auth/session-cookies';

export interface OperationalPortalGuardOptions {
  tenantSlug: string;
  fallbackPath: string;
  allowedRoles: ReadonlySet<StaffRole>;
}

export type OperationalPortalAuthorizationResult =
  | { authorized: true; session: AuthUserSummary; tenantCode: string }
  | { authorized: false; deniedView: ReactNode };

/**
 * Enforces authenticated Tenant-scoped role access for operational portals,
 * redirecting unauthenticated requests to `/login` with return context (or
 * refreshing an eligible session first) and returning a Vietnamese denial view
 * on role or Tenant mismatch.
 */
export async function authorizeOperationalPortal({
  tenantSlug,
  fallbackPath,
  allowedRoles,
}: OperationalPortalGuardOptions): Promise<OperationalPortalAuthorizationResult> {
  const session = await getServerSession();
  if (!session) {
    const currentPath = await resolveCurrentRequestPath(fallbackPath);
    const resumeUrl = await resolveResumeRedirectIfRefreshable(currentPath);
    redirect(
      resumeUrl ??
        buildLoginRedirectUrl({
          portal: 'tenant',
          reason: 'expired',
          tenantCode: tenantSlug,
          nextPath: currentPath,
        })
    );
  }

  if (
    !allowedRoles.has(session.primaryRole) ||
    !session.tenantCode ||
    session.tenantCode !== tenantSlug
  ) {
    const authorizedPortal = computePortalDestination(session.primaryRole, session.tenantCode);
    const denialMessage =
      session.primaryRole !== 'SUPERADMIN' && session.tenantCode !== tenantSlug
        ? 'Tài khoản này thuộc cơ sở khác và không có quyền truy cập mã cơ sở đang chọn.'
        : 'Vai trò hiện tại không có quyền mở cổng làm việc này.';

    return {
      authorized: false,
      deniedView: (
        <PortalAccessDenied
          authorizedPortal={authorizedPortal}
          message={denialMessage}
          theme="operational"
        />
      ),
    };
  }

  return { authorized: true, session, tenantCode: session.tenantCode };
}
