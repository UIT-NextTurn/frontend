import type { ReactNode } from 'react';

import { getServerAuthCookies } from '@/lib/auth/session-cookies';

export interface TenantAdminPageHeaderProps {
  tenantCode: string;
  fullName: string;
  email: string;
}

export interface TenantAdminPageFrameProps {
  title: string;
  tenantCode: string;
  fullName?: string;
  email?: string;
  children: ReactNode;
}

/**
 * Extracts tenant admin operational header metadata from server auth cookies,
 * falling back to `tenantSlug` when session metadata is unavailable.
 */
export async function getTenantAdminPageHeaderProps(
  tenantSlug: string
): Promise<TenantAdminPageHeaderProps> {
  const { session } = await getServerAuthCookies();

  return {
    tenantCode: session?.tenantCode ?? tenantSlug,
    fullName: session?.fullName ?? '',
    email: session?.email ?? '',
  };
}

/**
 * Shared operational page frame for Tenant Administrator Server Component pages.
 * Remains synchronous so server page tests can call `render(await Page(...))`.
 */
export function TenantAdminPageFrame({
  title,
  tenantCode,
  fullName = '',
  email = '',
  children,
}: TenantAdminPageFrameProps) {
  return (
    <div data-mode="operational" className="flex-1 bg-nt-paper px-4 py-6 text-nt-ink sm:px-6">
      <div className="mx-auto max-w-[1120px] space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-nt-rule pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-nt-control border border-nt-brand-border bg-nt-brand-wash px-2.5 py-0.5 text-xs font-semibold text-nt-brand">
                Quản trị viên cơ sở
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-nt-instrument border border-nt-rule bg-nt-well px-2 py-0.5 font-mono text-xs text-nt-ink-muted">
                <span>Mã cơ sở:</span>
                <strong className="font-semibold text-nt-ink">{tenantCode}</strong>
              </span>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-nt-ink">{title}</h1>
          </div>

          {(fullName || email) && (
            <div className="text-right text-xs text-nt-ink-muted">
              {fullName && <p className="font-semibold text-nt-ink">{fullName}</p>}
              {email && <p className="font-mono">{email}</p>}
            </div>
          )}
        </header>

        {children}
      </div>
    </div>
  );
}
