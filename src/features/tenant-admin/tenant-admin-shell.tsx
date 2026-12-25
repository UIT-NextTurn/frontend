'use client';

import {
  Activity,
  BarChart3,
  Bell,
  Briefcase,
  Calendar,
  Code2,
  MessageSquare,
  QrCode,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useSyncExternalStore } from 'react';

import {
  PortalShell,
  type PortalNavGroup,
  type PortalShellTheme,
} from '@/components/ui/portal-shell';
import { LogoutButton } from '@/features/auth/logout-button';
import {
  buildTenantAdminNavGroups,
  isTenantAdminNavActive,
  type TenantAdminNavIcon,
} from '@/features/tenant-admin/tenant-admin-nav';
import { cn } from '@/lib/utils';

const RAIL_STORAGE_KEY = 'nt_tenant_admin_rail_collapsed';
const RAIL_CHANGE_EVENT = 'nt-tenant-admin-rail-change';
const SESSION_REFRESH_INTERVAL_MS = 210_000;
let memoryCollapsed: boolean | null = null;

const NAV_ICON_MAP: Record<TenantAdminNavIcon, LucideIcon> = {
  activity: Activity,
  barChart: BarChart3,
  briefcase: Briefcase,
  users: Users,
  calendar: Calendar,
  qrCode: QrCode,
  messageSquare: MessageSquare,
  bell: Bell,
  code: Code2,
  shieldCheck: ShieldCheck,
};

const TENANT_ADMIN_PORTAL_THEME: PortalShellTheme = {
  shellClassName: 'bg-nt-paper text-nt-ink',
  railClassName: 'border-r border-nt-rule bg-nt-rail-tenant text-nt-on-brand',
  railHeaderBorderClassName: 'border-nt-on-brand/15',
  railFooterBorderClassName: 'border-nt-on-brand/15',
  mobileBarClassName: 'border-nt-rule bg-nt-rail-tenant text-nt-on-brand',
  mobileBarButtonClassName: 'text-nt-on-brand/80 hover:bg-nt-on-brand/10 hover:text-nt-on-brand',
  collapseButtonClassName: 'text-nt-on-brand/80 hover:bg-nt-on-brand/10 hover:text-nt-on-brand',
  navListClassName: 'px-2 py-3',
  navItemActiveClassName: 'bg-nt-brand text-nt-on-brand font-semibold',
  navItemInactiveClassName: 'text-nt-on-brand/80 hover:bg-nt-on-brand/10 hover:text-nt-on-brand',
  navItemDisabledClassName: 'text-nt-on-brand/40',
  navItemIndicatorClassName: 'bg-nt-brand-border',
  navGroupLabelClassName: 'text-nt-on-brand/60',
  navGroupDividerClassName: 'border-nt-on-brand/15',
  contentColumnClassName: 'overflow-x-auto bg-nt-paper',
};

export interface TenantAdminShellProps {
  tenantSlug: string;
  tenantCode: string;
  fullName: string;
  email: string;
  children: ReactNode;
}

function readPersistedCollapse(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const raw = window.localStorage.getItem(RAIL_STORAGE_KEY);
    if (raw === 'true' || raw === 'false') {
      return raw === 'true';
    }
    return memoryCollapsed ?? false;
  } catch {
    return memoryCollapsed ?? false;
  }
}

function subscribeCollapse(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === RAIL_STORAGE_KEY) {
      onStoreChange();
    }
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(RAIL_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(RAIL_CHANGE_EVENT, onStoreChange);
  };
}

function getServerCollapseSnapshot(): boolean {
  return false;
}

/**
 * Persistent Operational layout shell for Tenant Administrator routes under `/<tenantSlug>/tenant/*`.
 * Renders the 220px/56px Deep Pine navigation rail alongside the Alabaster Mist main workspace.
 */
export function TenantAdminShell({
  tenantSlug,
  tenantCode,
  fullName,
  email,
  children,
}: TenantAdminShellProps) {
  const pathname = usePathname() ?? '';
  const collapsed = useSyncExternalStore(
    subscribeCollapse,
    readPersistedCollapse,
    getServerCollapseSnapshot
  );

  useEffect(() => {
    let lastRefreshAt = Date.now();
    const refreshSession = () => {
      lastRefreshAt = Date.now();
      void fetch('/api/auth/refresh', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      }).catch(() => undefined);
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
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const handleToggleCollapse = () => {
    const next = !collapsed;
    memoryCollapsed = next;
    try {
      window.localStorage.setItem(RAIL_STORAGE_KEY, String(next));
    } catch {
      // Storage unavailable (private browsing); keep in-memory state.
    }
    window.dispatchEvent(new Event(RAIL_CHANGE_EVENT));
  };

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
    <PortalShell
      dataMode="operational"
      asideLabel="Điều hướng quản trị cơ sở"
      navLabel="Phân hệ quản trị cơ sở"
      navGroups={navGroups}
      theme={TENANT_ADMIN_PORTAL_THEME}
      collapsible
      collapsed={collapsed}
      onToggleCollapse={handleToggleCollapse}
      railHeader={({ collapsed: isCollapsed }) =>
        !isCollapsed ? (
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-nt-on-brand">
              NextTurn
            </p>
            <p className="truncate text-[11px] text-nt-on-brand/70">Quản trị viên cơ sở</p>
          </div>
        ) : null
      }
      railSubHeader={({ collapsed: isCollapsed }) =>
        !isCollapsed ? (
          <div className="border-b border-nt-on-brand/15 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2 rounded-nt-instrument border border-nt-on-brand/20 bg-nt-on-brand/10 px-2.5 py-1.5">
              <span className="text-[11px] text-nt-on-brand/75">Mã cơ sở</span>
              <span className="truncate font-mono text-xs font-semibold text-nt-on-brand">
                {tenantCode}
              </span>
            </div>
          </div>
        ) : null
      }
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
