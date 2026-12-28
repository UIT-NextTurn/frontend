import 'server-only';

import type { ReactNode } from 'react';

import type { AuthUserSummary } from '@/features/auth/auth-session.schema';
import { authorizeOperationalPortal } from '@/features/auth/operational-portal-guard';

export interface TenantPortalOptions {
  tenantSlug: string;
  requiredRole: 'TENANT_ADMIN';
}

export type TenantPortalAuthorizationResult =
  { authorized: true; session: AuthUserSummary } | { authorized: false; deniedView: ReactNode };

/**
 * Enforces authenticated Tenant-scoped role access, redirecting unauthenticated
 * requests to `/login` with return context and returning a Vietnamese denial
 * view on role or tenant mismatch.
 */
export async function authorizeTenantPortal({
  tenantSlug,
  requiredRole,
}: TenantPortalOptions): Promise<TenantPortalAuthorizationResult> {
  const result = await authorizeOperationalPortal({
    tenantSlug,
    fallbackPath: `/${tenantSlug}/tenant`,
    allowedRoles: new Set([requiredRole]),
  });

  if (!result.authorized) {
    return result;
  }

  return { authorized: true, session: result.session };
}
