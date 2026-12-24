'use client';

import {
  Activity,
  BarChart3,
  Bell,
  Briefcase,
  Calendar,
  Code2,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useSyncExternalStore } from 'react';

import { LogoutButton } from '@/features/auth/logout-button';
import {
  buildTenantAdminNavGroups,
  isTenantAdminNavActive,
  type TenantAdminNavIcon,
} from '@/features/tenant-admin/tenant-admin-nav';
import { cn } from '@/lib/utils';

const RAIL_STORAGE_KEY = 'nt_tenant_admin_rail_collapsed';
const RAIL_CHANGE_EVENT = 'nt-tenant-admin-rail-change';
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

  const navGroups = buildTenantAdminNavGroups(tenantSlug);

  return (
    <div data-mode="operational" className="flex min-h-screen w-full bg-nt-paper text-nt-ink">
      <aside
        aria-label="Điều hướng quản trị cơ sở"
        data-collapsed={collapsed ? 'true' : 'false'}
        className={cn(
          'flex shrink-0 flex-col border-r border-nt-rule bg-nt-rail-tenant text-nt-on-brand transition-[width] duration-150 motion-reduce:transition-none',
          collapsed ? 'w-[56px]' : 'w-[220px]'
        )}
      >
        <div
          className={cn(
            'flex h-14 items-center border-b border-nt-on-brand/15 px-3',
            collapsed ? 'justify-center' : 'justify-between gap-2'
          )}
        >
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-nt-on-brand">
                NextTurn
              </p>
              <p className="truncate text-[11px] text-nt-on-brand/70">Quản trị viên cơ sở</p>
            </div>
          )}

          <button
            type="button"
            onClick={handleToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
            title={collapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-nt-control text-nt-on-brand/80 transition-colors hover:bg-nt-on-brand/10 hover:text-nt-on-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand-border"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        </div>

        {!collapsed && (
          <div className="border-b border-nt-on-brand/15 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2 rounded-nt-instrument border border-nt-on-brand/20 bg-nt-on-brand/10 px-2.5 py-1.5">
              <span className="text-[11px] text-nt-on-brand/75">Mã cơ sở</span>
              <span className="truncate font-mono text-xs font-semibold text-nt-on-brand">
                {tenantCode}
              </span>
            </div>
          </div>
        )}

        <nav aria-label="Phân hệ quản trị cơ sở" className="flex-1 overflow-y-auto px-2 py-3">
          <div className="space-y-4">
            {navGroups.map((group) => (
              <div key={group.id} className="space-y-1">
                {!collapsed ? (
                  <p className="px-2 pb-1 text-[11px] font-semibold tracking-wide text-nt-on-brand/60">
                    {group.label}
                  </p>
                ) : (
                  <div className="mx-2 my-1 border-t border-nt-on-brand/15" aria-hidden="true" />
                )}

                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = NAV_ICON_MAP[item.icon];
                    if (item.disabled) {
                      return (
                        <li key={item.id}>
                          <span
                            aria-disabled="true"
                            title={
                              collapsed ? `${item.label} (Sắp ra mắt)` : 'Tính năng sắp ra mắt'
                            }
                            className={cn(
                              'flex cursor-not-allowed items-center rounded-nt-control text-xs font-medium text-nt-on-brand/40 select-none',
                              collapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-2.5 py-2'
                            )}
                          >
                            <Icon
                              className="h-4 w-4 shrink-0"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                            {!collapsed && <span className="truncate">{item.label}</span>}
                          </span>
                        </li>
                      );
                    }

                    const active = isTenantAdminNavActive(pathname, item);

                    return (
                      <li key={item.id}>
                        <Link
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          title={collapsed ? item.label : undefined}
                          className={cn(
                            'group relative flex items-center rounded-nt-control text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nt-brand-border',
                            collapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-2.5 py-2',
                            active
                              ? 'bg-nt-brand text-nt-on-brand font-semibold'
                              : 'text-nt-on-brand/80 hover:bg-nt-on-brand/10 hover:text-nt-on-brand'
                          )}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-nt-brand-border"
                            />
                          )}
                          <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </nav>

        <div className={cn('border-t border-nt-on-brand/15', collapsed ? 'p-1.5' : 'p-2.5')}>
          {!collapsed && (
            <div className="mb-2.5 min-w-0 px-1">
              <p className="truncate text-xs font-semibold text-nt-on-brand">{fullName}</p>
              <p className="truncate font-mono text-[11px] text-nt-on-brand/70">{email}</p>
            </div>
          )}
          <LogoutButton
            variant="ghost"
            className={cn(
              'min-h-[44px] text-nt-on-brand/90 hover:bg-nt-on-brand/10 hover:text-nt-on-brand',
              collapsed
                ? 'mx-auto h-11 w-11 px-0 [&_span]:sr-only'
                : 'w-full justify-start border border-nt-on-brand/50'
            )}
          />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-x-auto bg-nt-paper">{children}</div>
    </div>
  );
}
