'use client';

import { useQuery } from '@tanstack/react-query';
import { Activity, Building2, Gauge, LayoutDashboard, Shield } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useRef } from 'react';

import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import {
  PortalShell,
  type PortalNavGroup,
  type PortalShellTheme,
} from '@/components/ui/portal-shell';
import { LogoutButton } from '@/features/auth/logout-button';
import { cn } from '@/lib/utils';

const PLATFORM_PORTAL_THEME: PortalShellTheme = {
  shellClassName: 'bg-nt-platform-canvas text-nt-ink',
  railClassName: 'bg-nt-platform-rail text-nt-on-brand',
  railHeaderBorderClassName: 'border-nt-platform-banner',
  railFooterBorderClassName: 'border-nt-platform-banner p-4',
  mobileBarClassName: 'border-nt-platform-banner bg-nt-platform-rail text-nt-on-brand',
  mobileBarButtonClassName:
    'text-nt-lobby-muted hover:bg-nt-platform-banner hover:text-nt-on-brand',
  navListClassName: 'p-3',
  navItemBaseClassName: 'text-sm',
  navItemActiveClassName: 'bg-nt-platform-accent text-nt-on-brand',
  navItemInactiveClassName:
    'text-nt-lobby-muted hover:bg-nt-platform-banner hover:text-nt-on-brand',
  badgeClassName: 'bg-nt-amber-border text-nt-ink',
  contentColumnClassName: 'overflow-x-auto',
  mainClassName: 'p-4 sm:p-6',
};

export interface PlatformGovernanceShellProps {
  adminName: string;
  adminEmail: string;
  children: ReactNode;
}

interface HealthResponse {
  status?: string;
  ok?: boolean;
  data?: {
    status?: string;
  };
}

interface PendingCountResponse {
  success?: boolean;
  data?: {
    totalElements?: number;
  };
}

async function fetchPlatformHealth(): Promise<'healthy' | 'degraded'> {
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    if (!response.ok) {
      return 'degraded';
    }
    const body = (await response.json()) as HealthResponse;
    return (body.data?.status ?? body.status) === 'UP' || body.ok === true ? 'healthy' : 'degraded';
  } catch {
    return 'degraded';
  }
}

async function fetchPendingTenantsBadgeCount(): Promise<number> {
  try {
    const response = await fetch(
      '/api/admin/tenants?status=PENDING_APPROVAL&page=1&size=20&limit=1',
      {
        cache: 'no-store',
      }
    );
    if (!response.ok) {
      return 0;
    }
    const body = (await response.json()) as PendingCountResponse;
    return typeof body.data?.totalElements === 'number' ? body.data.totalElements : 0;
  } catch {
    return 0;
  }
}

/**
 * Authenticated Platform Governance shell (`src/app/admin/(console)/layout.tsx`).
 * Uses Platform Governance mode tokens (`--nt-platform-rail`, `--nt-platform-banner`,
 * `--nt-platform-accent`, `--nt-platform-canvas`) and fetches the pending badge
 * strictly from `GET /api/admin/tenants?status=PENDING_APPROVAL&limit=1`.
 */
export function PlatformGovernanceShell({
  adminName,
  adminEmail,
  children,
}: PlatformGovernanceShellProps) {
  const pathname = usePathname();
  const { announce } = useLiveAnnouncer();

  const { data: healthStatus = 'healthy' } = useQuery({
    queryKey: ['platform', 'health'],
    queryFn: fetchPlatformHealth,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const previousHealthStatusRef = useRef<'healthy' | 'degraded'>(healthStatus);

  useEffect(() => {
    if (previousHealthStatusRef.current !== healthStatus) {
      previousHealthStatusRef.current = healthStatus;
      announce(
        healthStatus === 'degraded'
          ? 'Cảnh báo: Hạ tầng gián đoạn.'
          : 'Hạ tầng đã ổn định trở lại.',
        healthStatus === 'degraded' ? 'assertive' : 'polite'
      );
    }
  }, [announce, healthStatus]);

  const { data: pendingCount = 0 } = useQuery({
    queryKey: ['platform', 'pending-badge'],
    queryFn: fetchPendingTenantsBadgeCount,
    staleTime: 30_000,
  });

  const navGroups: PortalNavGroup[] = [
    {
      id: 'platform',
      items: [
        {
          id: 'overview',
          href: '/admin',
          label: 'Tổng quan',
          icon: LayoutDashboard,
          active: pathname === '/admin',
          badge: null,
        },
        {
          id: 'tenants',
          href: '/admin/tenants',
          label: 'Cơ sở',
          icon: Building2,
          active: pathname?.startsWith('/admin/tenants') ?? false,
          badge: pendingCount > 0 ? pendingCount : null,
          badgeDataAttr: true,
        },
        {
          id: 'quotas',
          href: '/admin/quotas',
          label: 'Hạn ngạch',
          icon: Gauge,
          active: pathname?.startsWith('/admin/quotas') ?? false,
          badge: null,
        },
      ],
    },
  ];

  return (
    <PortalShell
      asideLabel="Điều hướng quản trị nền tảng"
      navLabel="Điều hướng nền tảng"
      navGroups={navGroups}
      theme={PLATFORM_PORTAL_THEME}
      expandedWidthClassName="w-60"
      railHeader={() => (
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-nt-control bg-nt-platform-accent text-nt-on-brand">
            <Shield className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">NextTurn</p>
            <p className="truncate text-xs text-nt-lobby-muted">Quản trị viên nền tảng</p>
          </div>
        </div>
      )}
      railFooter={() => (
        <div className="space-y-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-nt-on-brand">{adminName}</p>
            <p className="truncate font-mono text-xs text-nt-lobby-muted">{adminEmail}</p>
          </div>
          <LogoutButton
            variant="outline"
            focusTone="inverse"
            className="w-full border-nt-lobby-muted bg-nt-platform-banner text-nt-on-brand hover:bg-nt-platform-accent"
            redirectTo="/admin/login"
          />
        </div>
      )}
      topBanner={
        <header className="flex flex-wrap items-center justify-between gap-4 bg-nt-platform-banner px-4 py-3 text-nt-on-brand sm:px-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-nt-control bg-nt-platform-accent px-2.5 py-1 text-xs font-semibold">
              Toàn nền tảng
            </span>
            <span className="text-xs text-nt-lobby-muted">
              Điều phối cơ sở, phê duyệt và hạn ngạch
            </span>
          </div>

          <div
            data-health-badge={healthStatus}
            className="inline-flex items-center gap-1.5 rounded-nt-control border border-nt-platform-rail bg-nt-platform-rail px-2.5 py-1 text-xs font-semibold"
          >
            <Activity
              className={cn(
                'h-3.5 w-3.5 shrink-0',
                healthStatus === 'healthy' ? 'text-nt-lobby-serve-dot' : 'text-nt-crimson-border'
              )}
              aria-hidden="true"
            />
            <span>{healthStatus === 'healthy' ? 'Hạ tầng ổn định' : 'Hạ tầng gián đoạn'}</span>
          </div>
        </header>
      }
    >
      {children}
    </PortalShell>
  );
}
