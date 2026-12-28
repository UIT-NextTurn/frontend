import 'server-only';

import type { ReactNode } from 'react';

import type { AuthUserSummary, StaffRole } from '@/features/auth/auth-session.schema';
import { authorizeOperationalPortal } from '@/features/auth/operational-portal-guard';

const COUNTER_ACCESS_ROLES: ReadonlySet<StaffRole> = new Set(['COUNTER_STAFF', 'TENANT_ADMIN']);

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
  return authorizeOperationalPortal({
    tenantSlug,
    fallbackPath: `/${tenantSlug}/counter`,
    allowedRoles: COUNTER_ACCESS_ROLES,
  });
}
