'use client';

import type { ReactNode } from 'react';

import {
  TenantSurfaceSwitcher,
  type TenantStaffSurface,
} from '@/components/tenant-surface-switcher';
import { PortalShell, type PortalNavGroup } from '@/components/ui/portal-shell';
import type { StaffRole } from '@/features/auth/auth-session.schema';
import { LogoutButton } from '@/features/auth/logout-button';
import { cn } from '@/lib/utils';

export interface OperationalPortalShellProps {
  asideLabel: string;
  navLabel: string;
  navGroups: PortalNavGroup[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  roleSubtitle: string;
  tenantSlug: string;
  tenantCode: string;
  currentSurface: TenantStaffSurface;
  primaryRole: StaffRole;
  fullName: string;
  email: string;
  children: ReactNode;
}

/**
 * Shared operational `PortalShell` chrome for Tenant Administrator and Counter
 * Staff workspaces. Renders the brand header, `TenantSurfaceSwitcher`, and
 * unified footer identity + `LogoutButton` controls.
 */
export function OperationalPortalShell({
  asideLabel,
  navLabel,
  navGroups,
  collapsed,
  onToggleCollapse,
  roleSubtitle,
  tenantSlug,
  tenantCode,
  currentSurface,
  primaryRole,
  fullName,
  email,
  children,
}: OperationalPortalShellProps) {
  return (
    <PortalShell
      dataMode="operational"
      asideLabel={asideLabel}
      navLabel={navLabel}
      navGroups={navGroups}
      variant="operational"
      collapsible
      collapsed={collapsed}
      onToggleCollapse={onToggleCollapse}
      railHeader={({ collapsed: isCollapsed }) =>
        !isCollapsed ? (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-nt-on-brand">
              NextTurn
            </p>
            <p className="truncate text-[11px] text-nt-on-brand/70">{roleSubtitle}</p>
          </div>
        ) : null
      }
      railSubHeader={({ collapsed: isCollapsed }) => (
        <TenantSurfaceSwitcher
          tenantSlug={tenantSlug}
          tenantCode={tenantCode}
          currentSurface={currentSurface}
          primaryRole={primaryRole}
          collapsed={isCollapsed}
        />
      )}
      railFooter={({ collapsed: isCollapsed }) => (
        <div className={isCollapsed ? 'p-1.5' : 'p-2.5'}>
          {!isCollapsed && (
            <div className="mb-2.5 min-w-0 px-1">
              <p className="truncate text-xs font-semibold text-nt-on-brand">{fullName}</p>
              <p className="truncate font-mono text-[11px] text-nt-on-brand/70">{email}</p>
            </div>
          )}
          <LogoutButton
            variant="ghost"
            focusTone="inverse"
            className={cn(
              'min-h-[44px] text-nt-on-brand/90 hover:bg-nt-on-brand/10 hover:text-nt-on-brand',
              isCollapsed
                ? 'mx-auto h-11 w-11 px-0 [&_span]:sr-only'
                : 'w-full justify-start border border-nt-on-brand/50'
            )}
          />
        </div>
      )}
    >
      {children}
    </PortalShell>
  );
}
