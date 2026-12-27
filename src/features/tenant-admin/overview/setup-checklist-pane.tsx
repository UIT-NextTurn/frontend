'use client';

import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Globe,
  LayoutDashboard,
  Monitor,
  Rocket,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import {
  ArchitecturalPane,
  ArchitecturalPaneContent,
  ArchitecturalPaneDescription,
  ArchitecturalPaneHeader,
  ArchitecturalPaneTitle,
} from '@/components/ui/architectural-pane';
import { Button } from '@/components/ui/button';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { BADGE_CLASSNAME } from '@/features/tenant-admin/shared/tenant-admin-helpers';
import { copyTextWithFallback } from '@/lib/clipboard';
import { cn } from '@/lib/utils';

import type { SetupReadinessResult } from './use-setup-readiness';

const LAUNCHPAD_CHANGE_EVENT = 'nt-tenant-launchpad-change';
const memoryDismissedByTenant = new Map<string, boolean>();

function launchpadStorageKey(tenantSlug: string): string {
  return `nt_tenant_launchpad_dismissed:${tenantSlug}`;
}

function readPersistedDismissal(tenantSlug: string): boolean {
  const memoryFallback = memoryDismissedByTenant.get(tenantSlug) ?? false;
  if (typeof window === 'undefined') {
    return false;
  }
  try {
    const raw = window.localStorage.getItem(launchpadStorageKey(tenantSlug));
    if (raw === 'true' || raw === 'false') {
      return raw === 'true';
    }
    return memoryFallback;
  } catch {
    return memoryFallback;
  }
}

function subscribeDismissal(tenantSlug: string, onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const storageKey = launchpadStorageKey(tenantSlug);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey) {
      onStoreChange();
    }
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(LAUNCHPAD_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(LAUNCHPAD_CHANGE_EVENT, onStoreChange);
  };
}

function getServerDismissalSnapshot(): boolean {
  return false;
}

function buildAbsoluteSurfaceUrl(path: string): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${path}`;
  }
  return path;
}

type LaunchpadCopyKey = 'display' | 'customer';

interface LaunchpadCopyFeedback {
  key: LaunchpadCopyKey;
  status: 'copied' | 'error';
  message: string;
}

export interface SetupChecklistPaneProps {
  tenantSlug: string;
  readiness: SetupReadinessResult;
}

/**
 * Compact 4-step onboarding checklist rendered above the KPI ledger on
 * `/<tenantSlug>/tenant` when setup is incomplete. Once all four prerequisites
 * are complete, transitions to a dismissible operational launchpad (persisted
 * per Tenant in `localStorage`) linking to the counter workspace, Lobby Display,
 * and public Customer booking page.
 */
export function SetupChecklistPane({ tenantSlug, readiness }: SetupChecklistPaneProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<LaunchpadCopyFeedback | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const { announce } = useLiveAnnouncer();

  const subscribe = useCallback(
    (onStoreChange: () => void) => subscribeDismissal(tenantSlug, onStoreChange),
    [tenantSlug]
  );
  const getSnapshot = useCallback(() => readPersistedDismissal(tenantSlug), [tenantSlug]);
  const dismissed = useSyncExternalStore(subscribe, getSnapshot, getServerDismissalSnapshot);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  if (readiness.isLoading || readiness.isError || readiness.steps.length === 0) {
    return null;
  }

  const encodedSlug = encodeURIComponent(tenantSlug);

  if (readiness.isAllComplete) {
    if (dismissed) {
      return null;
    }

    const counterPath = `/${encodedSlug}/counter`;
    const displayPath = `/${encodedSlug}/display`;
    const customerPath = `/${encodedSlug}`;

    const handleDismiss = () => {
      memoryDismissedByTenant.set(tenantSlug, true);
      try {
        window.localStorage.setItem(launchpadStorageKey(tenantSlug), 'true');
      } catch {
        // Storage unavailable (private browsing); keep in-memory state.
      }
      window.dispatchEvent(new Event(LAUNCHPAD_CHANGE_EVENT));
    };

    const handleCopyLink = async (key: LaunchpadCopyKey, path: string, label: string) => {
      const copied = await copyTextWithFallback(buildAbsoluteSurfaceUrl(path));
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }

      if (copied) {
        const message = `Đã sao chép liên kết ${label} vào bảng nhớ tạm.`;
        setCopyFeedback({ key, status: 'copied', message });
        announce(message, 'polite');
        copyTimerRef.current = window.setTimeout(() => {
          copyTimerRef.current = null;
          setCopyFeedback(null);
        }, 2000);
        return;
      }

      const message = `Không thể sao chép liên kết ${label}. Vui lòng thử lại.`;
      setCopyFeedback({ key, status: 'error', message });
      announce(message, 'assertive');
    };

    const publicSurfaceCards: Array<{
      key: LaunchpadCopyKey;
      label: string;
      path: string;
      icon: typeof Monitor;
    }> = [
      {
        key: 'display',
        label: 'Màn hình sảnh',
        path: displayPath,
        icon: Monitor,
      },
      {
        key: 'customer',
        label: 'Trang đặt lịch khách hàng',
        path: customerPath,
        icon: Globe,
      },
    ];

    return (
      <ArchitecturalPane
        aria-labelledby="operational-launchpad-heading"
        data-operational-launchpad="active"
        className="border-nt-brand-border"
      >
        <ArchitecturalPaneHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Rocket
                className="h-4 w-4 shrink-0 text-nt-brand"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <ArchitecturalPaneTitle id="operational-launchpad-heading">
                Sẵn sàng vận hành
              </ArchitecturalPaneTitle>
            </div>
            <ArchitecturalPaneDescription>
              Thiết lập {readiness.completedCount}/{readiness.totalSteps} bước hoàn tất. Mở nhanh
              các bề mặt vận hành hoặc sao chép liên kết cho thiết bị tại sảnh.
            </ArchitecturalPaneDescription>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDismiss}
            aria-label="Ẩn bảng khởi chạy vận hành"
            className="min-h-[36px] self-start px-2.5 text-xs text-nt-ink-muted hover:text-nt-ink"
          >
            Ẩn
          </Button>
        </ArchitecturalPaneHeader>

        <ArchitecturalPaneContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            <div className="flex flex-col justify-between gap-3 rounded-nt-control border border-nt-rule bg-nt-paper/70 p-3.5">
              <div className="flex items-center gap-2">
                <LayoutDashboard
                  className="h-4 w-4 shrink-0 text-nt-brand"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-nt-ink">Quầy phục vụ</span>
              </div>
              <div>
                <Button asChild size="sm" className="min-h-[36px] px-3 text-xs">
                  <Link href={counterPath}>
                    <span>Mở quầy</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </div>

            {publicSurfaceCards.map((surface) => {
              const Icon = surface.icon;
              const isCopied =
                copyFeedback?.key === surface.key && copyFeedback.status === 'copied';

              return (
                <div
                  key={surface.key}
                  className="flex flex-col justify-between gap-3 rounded-nt-control border border-nt-rule bg-nt-paper/70 p-3.5"
                >
                  <div className="flex items-center gap-2">
                    <Icon
                      className="h-4 w-4 shrink-0 text-nt-brand"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-semibold text-nt-ink">{surface.label}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      asChild
                      variant="secondary"
                      size="sm"
                      className="min-h-[36px] px-3 text-xs"
                    >
                      <a href={surface.path} target="_blank" rel="noopener noreferrer">
                        <ExternalLink
                          className="h-3.5 w-3.5"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        <span>Mở tab mới</span>
                      </a>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleCopyLink(surface.key, surface.path, surface.label)}
                      aria-label={`Sao chép liên kết ${surface.label}`}
                      className="min-h-[36px] px-3 text-xs"
                    >
                      {isCopied ? (
                        <Check
                          className="h-3.5 w-3.5 text-nt-moss-ink"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                      ) : (
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>{isCopied ? 'Đã sao chép' : 'Sao chép liên kết'}</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {copyFeedback ? (
            <p
              role={copyFeedback.status === 'error' ? 'alert' : 'status'}
              aria-live={copyFeedback.status === 'error' ? 'assertive' : 'polite'}
              className={cn(
                'rounded-nt-control border px-3 py-1.5 text-xs font-medium',
                copyFeedback.status === 'error'
                  ? 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink'
                  : 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink'
              )}
            >
              {copyFeedback.message}
            </p>
          ) : null}
        </ArchitecturalPaneContent>
      </ArchitecturalPane>
    );
  }

  const base = `/${encodedSlug}/tenant`;
  const progressPercent = Math.round((readiness.completedCount / readiness.totalSteps) * 100);

  return (
    <ArchitecturalPane
      aria-labelledby="setup-checklist-heading"
      data-setup-checklist="active"
      className="border-nt-brand-border"
    >
      <ArchitecturalPaneHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ArchitecturalPaneTitle id="setup-checklist-heading">
              Thiết lập cơ sở để bắt đầu tiếp đón
            </ArchitecturalPaneTitle>
            <span
              data-setup-progress={`${readiness.completedCount}/${readiness.totalSteps}`}
              className={cn(
                BADGE_CLASSNAME,
                'border-nt-brand-border bg-nt-brand-wash text-nt-brand font-tabular'
              )}
            >
              {readiness.completedCount}/{readiness.totalSteps} bước hoàn tất
            </span>
          </div>
          <ArchitecturalPaneDescription>
            Hoàn thành 4 bước cốt lõi dưới đây để khách hàng có thể đặt hẹn và quét mã nhận số thứ
            tự.
          </ArchitecturalPaneDescription>
        </div>

        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-expanded={!collapsed}
          aria-controls={!collapsed ? 'setup-checklist-steps' : undefined}
          onClick={() => setCollapsed((prev) => !prev)}
          className="min-h-[36px] self-start px-3 text-xs sm:self-center"
        >
          {collapsed ? (
            <>
              <span>Mở rộng</span>
              <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </>
          ) : (
            <>
              <span>Thu gọn</span>
              <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </>
          )}
        </Button>
      </ArchitecturalPaneHeader>

      {!collapsed && (
        <ArchitecturalPaneContent id="setup-checklist-steps" className="space-y-4">
          <div
            role="progressbar"
            aria-label="Tiến độ thiết lập cơ sở"
            aria-valuemin={0}
            aria-valuemax={readiness.totalSteps}
            aria-valuenow={readiness.completedCount}
            className="h-1.5 w-full overflow-hidden rounded-full bg-nt-well"
          >
            <div
              className="h-full rounded-full bg-nt-brand transition-all duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <ol className="grid gap-2.5 lg:grid-cols-2">
            {readiness.steps.map((step) => {
              const isNext = step.id === readiness.nextStepId;
              const href = `${base}/${step.path}`;

              return (
                <li
                  key={step.id}
                  data-setup-step={step.id}
                  data-setup-step-state={step.completed ? 'completed' : isNext ? 'next' : 'pending'}
                  className={cn(
                    'flex flex-col justify-between gap-3 rounded-nt-control border p-3.5 transition-colors sm:flex-row sm:items-center',
                    step.completed
                      ? 'border-nt-moss-border bg-nt-moss-wash/50'
                      : isNext
                        ? 'border-nt-brand-border bg-nt-brand-wash/45'
                        : 'border-nt-rule bg-nt-paper/60'
                  )}
                >
                  <div className="flex items-start gap-3">
                    {step.completed ? (
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0 text-nt-moss-ink"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className={cn(
                          'font-tabular mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs font-semibold',
                          isNext
                            ? 'border-nt-brand bg-nt-brand text-nt-on-brand'
                            : 'border-nt-rule-strong bg-nt-surface text-nt-ink-muted'
                        )}
                      >
                        {step.order}
                      </span>
                    )}

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-nt-ink">
                          Bước {step.order}: {step.title}
                        </p>
                        {step.completed ? (
                          <span
                            className={cn(
                              BADGE_CLASSNAME,
                              'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink'
                            )}
                          >
                            Hoàn tất
                          </span>
                        ) : isNext ? (
                          <span
                            className={cn(
                              BADGE_CLASSNAME,
                              'border-nt-brand-border bg-nt-brand-wash text-nt-brand'
                            )}
                          >
                            Bước tiếp theo
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs leading-relaxed text-nt-ink-muted">
                        {step.description}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 pl-8 sm:pl-0">
                    {step.completed ? (
                      <Link
                        href={href}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-nt-moss-ink hover:underline"
                      >
                        <span>Xem lại</span>
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </Link>
                    ) : (
                      <Button
                        asChild
                        size="sm"
                        variant={isNext ? 'default' : 'secondary'}
                        className="min-h-[36px] px-3 text-xs"
                      >
                        <Link href={href}>
                          <span>{step.actionLabel}</span>
                          <ArrowRight
                            className="h-3.5 w-3.5"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </Link>
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </ArchitecturalPaneContent>
      )}
    </ArchitecturalPane>
  );
}
