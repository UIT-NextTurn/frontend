'use client';

import { ClipboardList, LayoutDashboard, QrCode, type LucideIcon } from 'lucide-react';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { OperationalPortalShell } from '@/components/operational-portal-shell';
import type { PortalNavGroup } from '@/components/ui/portal-shell';
import { usePersistedRailCollapse } from '@/components/use-persisted-rail-collapse';
import type { StaffRole } from '@/features/auth/auth-session.schema';
import { PortalSessionGuard } from '@/features/auth/portal-session-guard';
import {
  buildCounterNavItems,
  isCounterNavActive,
  type CounterNavIcon,
} from '@/features/counter/counter-nav';

const RAIL_CHANGE_EVENT = 'nt-counter-rail-change';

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
  const { collapsed, toggleCollapse } = usePersistedRailCollapse(
    railStorageKey(tenantCode),
    RAIL_CHANGE_EVENT
  );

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
    <OperationalPortalShell
      asideLabel="Điều hướng nhân viên quầy"
      navLabel="Phân hệ quầy phục vụ"
      navGroups={navGroups}
      collapsed={collapsed}
      onToggleCollapse={toggleCollapse}
      roleSubtitle={roleSubtitle}
      tenantSlug={tenantSlug}
      tenantCode={tenantCode}
      currentSurface="counter"
      primaryRole={primaryRole}
      fullName={fullName}
      email={email}
    >
      <PortalSessionGuard
        portal="tenant"
        tenantCode={tenantCode}
        testId="counter-session-expired-card"
        allowRetry
      >
        {children}
      </PortalSessionGuard>
    </OperationalPortalShell>
  );
}
