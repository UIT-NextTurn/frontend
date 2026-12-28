'use client';

import {
  Activity,
  ChartColumn,
  Bell,
  Briefcase,
  Calendar,
  CodeXml,
  MessageSquare,
  QrCode,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';

import { OperationalPortalShell } from '@/components/operational-portal-shell';
import type { PortalNavGroup } from '@/components/ui/portal-shell';
import { usePersistedRailCollapse } from '@/components/use-persisted-rail-collapse';
import {
  PortalSessionGuardContent,
  PortalSessionGuardProvider,
  usePortalSessionGuard,
} from '@/features/auth/portal-session-guard';
import {
  buildTenantAdminNavGroups,
  isTenantAdminNavActive,
  type TenantAdminNavIcon,
} from '@/features/tenant-admin/tenant-admin-nav';
import { refreshClientSession } from '@/lib/auth/client-session-refresh';

const RAIL_STORAGE_KEY = 'nt_tenant_admin_rail_collapsed';
const RAIL_CHANGE_EVENT = 'nt-tenant-admin-rail-change';
const SESSION_REFRESH_INTERVAL_MS = 210_000;

const NAV_ICON_MAP: Record<TenantAdminNavIcon, LucideIcon> = {
  activity: Activity,
  barChart: ChartColumn,
  briefcase: Briefcase,
  users: Users,
  calendar: Calendar,
  qrCode: QrCode,
  messageSquare: MessageSquare,
  bell: Bell,
  code: CodeXml,
  shieldCheck: ShieldCheck,
};

export interface TenantAdminShellProps {
  tenantSlug: string;
  tenantCode: string;
  fullName: string;
  email: string;
  children: ReactNode;
}

/**
 * Persistent Operational layout shell for Tenant Administrator routes under `/<tenantSlug>/tenant/*`.
 * Renders the 220px/56px Deep Pine navigation rail alongside the Alabaster Mist main workspace.
 */
function TenantAdminShellInner({
  tenantSlug,
  tenantCode,
  fullName,
  email,
  children,
}: TenantAdminShellProps) {
  const pathname = usePathname() ?? '';
  const { isSessionExpired, markSessionExpired } = usePortalSessionGuard();
  const { collapsed, toggleCollapse } = usePersistedRailCollapse(
    RAIL_STORAGE_KEY,
    RAIL_CHANGE_EVENT
  );

  useEffect(() => {
    if (isSessionExpired) {
      return;
    }

    let cancelled = false;
    let lastRefreshAt = Date.now();
    const refreshSession = () => {
      lastRefreshAt = Date.now();
      void refreshClientSession().then((result) => {
        if (!cancelled && result.unauthorized) {
          markSessionExpired();
        }
      });
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshSession();
      }
    }, SESSION_REFRESH_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastRefreshAt >= SESSION_REFRESH_INTERVAL_MS
      ) {
        refreshSession();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isSessionExpired, markSessionExpired]);

  const navGroups: PortalNavGroup[] = buildTenantAdminNavGroups(tenantSlug).map((group) => ({
    id: group.id,
    label: group.label,
    items: group.items.map((item) => ({
      id: item.id,
      href: item.href,
      label: item.label,
      icon: NAV_ICON_MAP[item.icon],
      active: !item.disabled && isTenantAdminNavActive(pathname, item),
      disabled: item.disabled,
    })),
  }));

  return (
    <OperationalPortalShell
      asideLabel="Điều hướng quản trị cơ sở"
      navLabel="Phân hệ quản trị cơ sở"
      navGroups={navGroups}
      collapsed={collapsed}
      onToggleCollapse={toggleCollapse}
      roleSubtitle="Quản trị viên cơ sở"
      tenantSlug={tenantSlug}
      tenantCode={tenantCode}
      currentSurface="tenant-admin"
      primaryRole="TENANT_ADMIN"
      fullName={fullName}
      email={email}
    >
      <PortalSessionGuardContent portal="tenant" tenantCode={tenantCode} allowRetry>
        {children}
      </PortalSessionGuardContent>
    </OperationalPortalShell>
  );
}

/**
 * Persistent Operational layout shell for Tenant Administrator routes under `/<tenantSlug>/tenant/*`.
 * Renders the 220px/56px Deep Pine navigation rail alongside the Alabaster Mist main workspace.
 */
export function TenantAdminShell(props: TenantAdminShellProps) {
  return (
    <PortalSessionGuardProvider>
      <TenantAdminShellInner {...props} />
    </PortalSessionGuardProvider>
  );
}
