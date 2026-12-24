'use client';

import { useQuery } from '@tanstack/react-query';
import { Activity, Building2, Gauge, LayoutDashboard, Shield } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useEffect, useRef } from 'react';

import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { LogoutButton } from '@/features/auth/logout-button';
import { cn } from '@/lib/utils';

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

  const navItems = [
    {
      href: '/admin',
      label: 'Tổng quan',
      icon: LayoutDashboard,
      active: pathname === '/admin',
      badge: null,
    },
    {
      href: '/admin/tenants',
      label: 'Cơ sở',
      icon: Building2,
      active: pathname?.startsWith('/admin/tenants') ?? false,
      badge: pendingCount > 0 ? pendingCount : null,
    },
    {
      href: '/admin/quotas',
      label: 'Hạn ngạch',
      icon: Gauge,
      active: pathname?.startsWith('/admin/quotas') ?? false,
      badge: null,
    },
  ];

  return (
    <div className="flex min-h-screen bg-nt-platform-canvas text-nt-ink">
      {/* Persistent 240px Deep Graphite Left Rail */}
      <aside className="flex w-60 shrink-0 flex-col justify-between bg-nt-platform-rail text-nt-on-brand">
        <div>
          <div className="flex items-center gap-2.5 border-b border-nt-platform-banner px-5 py-4">
            <div className="flex h-8 w-8 items-center justify-center rounded-nt-control bg-nt-platform-accent text-nt-on-brand">
              <Shield className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">NextTurn</p>
              <p className="truncate text-xs text-nt-lobby-muted">Quản trị viên nền tảng</p>
            </div>
          </div>

          <nav aria-label="Điều hướng nền tảng" className="space-y-1 p-3">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={item.active ? 'page' : undefined}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-nt-control px-3 py-2.5 text-sm font-medium transition-colors',
                    item.active
                      ? 'bg-nt-platform-accent text-nt-on-brand'
                      : 'text-nt-lobby-muted hover:bg-nt-platform-banner hover:text-nt-on-brand'
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== null ? (
                    <span
                      data-pending-badge="true"
                      className="font-tabular rounded-full bg-nt-amber-border px-2 py-0.5 text-xs font-bold text-nt-ink"
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-nt-platform-banner p-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-nt-on-brand">{adminName}</p>
            <p className="truncate font-mono text-xs text-nt-lobby-muted">{adminEmail}</p>
          </div>
          <LogoutButton
            variant="outline"
            className="w-full border-nt-lobby-muted bg-nt-platform-banner text-nt-on-brand hover:bg-nt-platform-accent"
            redirectTo="/admin/login"
          />
        </div>
      </aside>

      {/* Main Governance Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-x-auto">
        {/* Top Global Scope Banner */}
        <header className="flex flex-wrap items-center justify-between gap-4 bg-nt-platform-banner px-6 py-3 text-nt-on-brand">
          <div className="flex items-center gap-2.5">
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

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
