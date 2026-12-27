'use client';

import { ClipboardList, LayoutDashboard, QrCode, type LucideIcon } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { type ReactNode, useCallback, useSyncExternalStore } from 'react';

import { TenantSurfaceSwitcher } from '@/components/tenant-surface-switcher';
import { PortalShell, type PortalNavGroup } from '@/components/ui/portal-shell';
import type { StaffRole } from '@/features/auth/auth-session.schema';
import { LogoutButton } from '@/features/auth/logout-button';
import { PortalSessionGuard } from '@/features/auth/portal-session-guard';
import {
  buildCounterNavItems,
  isCounterNavActive,
  type CounterNavIcon,
} from '@/features/counter/counter-nav';
import { cn } from '@/lib/utils';

const RAIL_CHANGE_EVENT = 'nt-counter-rail-change';
const memoryCollapsedByTenant = new Map<string, boolean>();

function railStorageKey(tenantCode: string): string {
  return `nt_counter_rail_collapsed:${tenantCode}`;
}

const NAV_ICON_MAP: Record<CounterNavIcon, LucideIcon> = {
  console: LayoutDashboard,
  intake: ClipboardList,
  qr: QrCode,
};

export interface CounterShellProps {
  tenantSlug: string;
  tenantCode: string;
  fullName: string;
  email: string;
  primaryRole?: StaffRole;
  children: ReactNode;
}

function readPersistedCollapse(tenantCode: string): boolean {
  const memoryFallback = memoryCollapsedByTenant.get(tenantCode) ?? false;
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const raw = window.localStorage.getItem(railStorageKey(tenantCode));
    if (raw === 'true' || raw === 'false') {
      return raw === 'true';
    }
    return memoryFallback;
  } catch {
    return memoryFallback;
  }
}

function subscribeCollapse(tenantCode: string, onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const storageKey = railStorageKey(tenantCode);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey) {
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
 * Persistent Operational layout shell for Counter Staff routes under
 * `/<tenantSlug>/counter/*`. Renders the 220px/56px Deep Pine navigation rail
 * alongside the Civic Porcelain main workspace.
 */
export function CounterShell({
  tenantSlug,
  tenantCode,
  fullName,
  email,
  primaryRole = 'COUNTER_STAFF',
  children,
}: CounterShellProps) {
  const roleSubtitle = primaryRole === 'TENANT_ADMIN' ? 'Quản trị viên cơ sở' : 'Nhân viên quầy';
  const pathname = usePathname() ?? '';
  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeCollapse(tenantCode, onStoreChange),
    [tenantCode]
  );
  const getSnapshot = useCallback(() => readPersistedCollapse(tenantCode), [tenantCode]);
  const collapsed = useSyncExternalStore(subscribe, getSnapshot, getServerCollapseSnapshot);

  const handleToggleCollapse = () => {
    const next = !collapsed;
    memoryCollapsedByTenant.set(tenantCode, next);
    try {
      window.localStorage.setItem(railStorageKey(tenantCode), String(next));
    } catch {
      // Storage unavailable (private browsing); keep in-memory state.
    }
    window.dispatchEvent(new Event(RAIL_CHANGE_EVENT));
  };

  const navItems = buildCounterNavItems(tenantSlug);
  const navGroups: PortalNavGroup[] = [
    {
      id: 'counter',
      items: navItems.map((item) => ({
        id: item.id,
        href: item.href,
        label: item.label,
        icon: NAV_ICON_MAP[item.icon],
        active: isCounterNavActive(pathname, item),
      })),
    },
  ];

  return (
    <PortalShell
      dataMode="operational"
      asideLabel="Điều hướng nhân viên quầy"
      navLabel="Phân hệ quầy phục vụ"
      navGroups={navGroups}
      variant="operational"
      collapsible
      collapsed={collapsed}
      onToggleCollapse={handleToggleCollapse}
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
          currentSurface="counter"
          primaryRole={primaryRole}
          collapsed={isCollapsed}
        />
      )}
      railFooter={({ collapsed: isCollapsed }) => (
        <div className="p-2.5">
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
              'min-h-[36px] text-nt-on-brand/90 hover:bg-nt-on-brand/10 hover:text-nt-on-brand',
              isCollapsed
                ? 'mx-auto h-9 w-9 px-0 [&_span]:sr-only'
                : 'w-full justify-start border border-nt-on-brand/50'
            )}
          />
        </div>
      )}
    >
      <PortalSessionGuard
        portal="tenant"
        tenantCode={tenantCode}
        testId="counter-session-expired-card"
        allowRetry
      >
        {children}
      </PortalSessionGuard>
    </PortalShell>
  );
}
