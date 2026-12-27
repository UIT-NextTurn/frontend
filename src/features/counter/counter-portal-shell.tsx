import 'server-only';

import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import {
  type AuthUserSummary,
  computePortalDestination,
} from '@/features/auth/auth-session.schema';
import { PortalAccessDenied } from '@/features/auth/portal-guard-view';
import { buildLoginRedirectUrl } from '@/lib/auth/login-redirect';
import {
  getServerSession,
  resolveCurrentRequestPath,
  resolveResumeRedirectIfRefreshable,
} from '@/lib/auth/session-cookies';

const COUNTER_ACCESS_ROLES = new Set(['COUNTER_STAFF', 'TENANT_ADMIN']);

export type CounterPortalAuthorizationResult =
  | { authorized: true; session: AuthUserSummary; tenantCode: string }
  | { authorized: false; deniedView: ReactNode };

/**
 * Enforces authenticated `COUNTER_STAFF` or `TENANT_ADMIN` Tenant Staff access
 * for `/<tenantSlug>/counter/*`, redirecting unauthenticated requests to
 * `/login` with return context and returning a Vietnamese denial view on role
 * or Tenant mismatch.
 */
export async function authorizeCounterPortal({
  tenantSlug,
}: {
  tenantSlug: string;
}): Promise<CounterPortalAuthorizationResult> {
  const session = await getServerSession();
  if (!session) {
    const currentPath = await resolveCurrentRequestPath(`/${tenantSlug}/counter`);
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
    !COUNTER_ACCESS_ROLES.has(session.primaryRole) ||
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
