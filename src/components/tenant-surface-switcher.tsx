'use client';

import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Globe,
  LayoutDashboard,
  Monitor,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import {
  type FocusEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { Button } from '@/components/ui/button';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import type { StaffRole } from '@/features/auth/auth-session.schema';
import { copyTextWithFallback } from '@/lib/clipboard';
import { focusRing } from '@/lib/focus-ring';
import { cn } from '@/lib/utils';

export type TenantStaffSurface = 'tenant-admin' | 'counter';

export interface TenantSurfaceSwitcherProps {
  tenantSlug: string;
  tenantCode: string;
  currentSurface: TenantStaffSurface;
  primaryRole: StaffRole;
  collapsed?: boolean;
}

type PublicSurfaceKey = 'display' | 'customer';

interface CopyFeedbackState {
  key: PublicSurfaceKey;
  status: 'copied' | 'error';
  message: string;
}

function buildPublicSurfaceUrl(path: string): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${path}`;
  }
  return path;
}

/**
 * Compact cross-surface popover switcher rendered in `railSubHeader` of both
 * `TenantAdminShell` and `CounterShell`. Exposes authorized staff portals and
 * public surfaces (`Màn hình sảnh` and `Trang đặt lịch khách hàng`) with
 * open-in-new-tab and clipboard copy actions.
 */
export function TenantSurfaceSwitcher({
  tenantSlug,
  tenantCode,
  currentSurface,
  primaryRole,
  collapsed = false,
}: TenantSurfaceSwitcherProps) {
  const [open, setOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<CopyFeedbackState | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const popoverId = useId();
  const { announce } = useLiveAnnouncer();

  const encodedSlug = encodeURIComponent(tenantSlug);
  const adminPath = `/${encodedSlug}/tenant`;
  const counterPath = `/${encodedSlug}/counter`;
  const displayPath = `/${encodedSlug}/display`;
  const customerPath = `/${encodedSlug}`;

  const canAccessAdmin = primaryRole === 'TENANT_ADMIN';

  const closePopover = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        closePopover(false);
      }
    };

    const handleWindowKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        closePopover(true);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleWindowKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleWindowKeyDown, true);
    };
  }, [open, closePopover]);

  const handleContainerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (open && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePopover(true);
    }
  };

  const handleContainerBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!open) {
      return;
    }
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && containerRef.current?.contains(nextTarget)) {
      return;
    }
    setOpen(false);
  };

  const handleCopySurfaceLink = async (key: PublicSurfaceKey, path: string, label: string) => {
    const copied = await copyTextWithFallback(buildPublicSurfaceUrl(path));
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

  const publicSurfaces: Array<{
    key: PublicSurfaceKey;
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
    <div
      ref={containerRef}
      onKeyDown={handleContainerKeyDown}
      onBlur={handleContainerBlur}
      className={cn(
        'relative border-b border-nt-on-brand/15',
        collapsed ? 'flex justify-center p-1.5' : 'px-3 py-2.5'
      )}
    >
      {collapsed ? (
        <Button
          ref={triggerRef}
          type="button"
          variant="ghost"
          focusTone="inverse"
          size="icon"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          aria-label={`Chuyển đổi cổng và bề mặt (${tenantCode})`}
          title={`Mã cơ sở: ${tenantCode} — Chuyển đổi cổng và bề mặt`}
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            'mx-auto h-9 w-9 rounded-nt-instrument border border-nt-on-brand/50 bg-nt-on-brand/10 px-0 text-nt-on-brand hover:bg-nt-brand hover:text-nt-on-brand',
            open && 'bg-nt-brand border-nt-on-brand/70'
          )}
        >
          <ArrowLeftRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        </Button>
      ) : (
        <Button
          ref={triggerRef}
          type="button"
          variant="ghost"
          focusTone="inverse"
          aria-expanded={open}
          aria-controls={open ? popoverId : undefined}
          aria-label={`Chuyển đổi cổng và bề mặt — Mã cơ sở ${tenantCode}`}
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            'flex min-h-[44px] w-full items-center justify-between gap-2 rounded-nt-instrument border border-nt-on-brand/50 bg-nt-on-brand/10 px-2.5 py-1.5 text-left font-normal text-nt-on-brand hover:bg-nt-brand hover:text-nt-on-brand md:min-h-[36px]',
            open && 'bg-nt-brand border-nt-on-brand/70'
          )}
        >
          <span className="text-[11px] font-medium text-nt-on-brand/80">Mã cơ sở</span>
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate font-mono text-xs font-semibold text-nt-on-brand">
              {tenantCode}
            </span>
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5 shrink-0 text-nt-on-brand/80 transition-transform duration-150 motion-reduce:transition-none',
                open && 'rotate-90 md:rotate-0'
              )}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </span>
        </Button>
      )}

      {open ? (
        <div
          id={popoverId}
          role="region"
          aria-label="Chuyển đổi cổng và bề mặt"
          data-surface-switcher-popover="open"
          className={cn(
            'absolute inset-x-2 top-[calc(100%+4px)] z-50 rounded-nt-pane border border-nt-rule bg-nt-surface p-2 text-nt-ink shadow-nt-popover',
            'md:inset-x-auto md:top-1 md:left-[calc(100%+8px)] md:w-[288px]'
          )}
        >
          <div className="space-y-1">
            <p className="px-2 py-1 text-[11px] font-semibold tracking-wide text-nt-ink-muted">
              Cổng nhân sự
            </p>

            {canAccessAdmin ? (
              <Link
                href={adminPath}
                aria-current={currentSurface === 'tenant-admin' ? 'page' : undefined}
                onClick={() => closePopover(false)}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-nt-control px-2 py-2 text-xs font-medium transition-colors',
                  focusRing('default'),
                  currentSurface === 'tenant-admin'
                    ? 'bg-nt-brand-wash font-semibold text-nt-brand'
                    : 'text-nt-ink hover:bg-nt-paper'
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <ShieldCheck
                    className={cn(
                      'h-4 w-4 shrink-0',
                      currentSurface === 'tenant-admin' ? 'text-nt-brand' : 'text-nt-ink-muted'
                    )}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="truncate">Quản trị cơ sở</span>
                </span>
                {currentSurface === 'tenant-admin' ? (
                  <Check
                    className="h-3.5 w-3.5 shrink-0 text-nt-brand"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowLeftRight
                    className="h-3.5 w-3.5 shrink-0 text-nt-ink-muted"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
              </Link>
            ) : null}

            <Link
              href={counterPath}
              aria-current={currentSurface === 'counter' ? 'page' : undefined}
              onClick={() => closePopover(false)}
              className={cn(
                'flex items-center justify-between gap-2 rounded-nt-control px-2 py-2 text-xs font-medium transition-colors',
                focusRing('default'),
                currentSurface === 'counter'
                  ? 'bg-nt-brand-wash font-semibold text-nt-brand'
                  : 'text-nt-ink hover:bg-nt-paper'
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <LayoutDashboard
                  className={cn(
                    'h-4 w-4 shrink-0',
                    currentSurface === 'counter' ? 'text-nt-brand' : 'text-nt-ink-muted'
                  )}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span className="truncate">Quầy phục vụ</span>
              </span>
              {currentSurface === 'counter' ? (
                <Check
                  className="h-3.5 w-3.5 shrink-0 text-nt-brand"
                  strokeWidth={2}
                  aria-hidden="true"
                />
              ) : (
                <ArrowLeftRight
                  className="h-3.5 w-3.5 shrink-0 text-nt-ink-muted"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              )}
            </Link>
          </div>

          <div className="mt-2 space-y-1 border-t border-nt-rule pt-2">
            <p className="px-2 py-1 text-[11px] font-semibold tracking-wide text-nt-ink-muted">
              Bề mặt công khai
            </p>

            {publicSurfaces.map((surface) => {
              const Icon = surface.icon;
              const isCopied =
                copyFeedback?.key === surface.key && copyFeedback.status === 'copied';

              return (
                <div
                  key={surface.key}
                  className="flex items-center justify-between gap-1 rounded-nt-control px-2 py-1.5 transition-colors hover:bg-nt-paper"
                >
                  <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-nt-ink">
                    <Icon
                      className="h-4 w-4 shrink-0 text-nt-ink-muted"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span className="truncate">{surface.label}</span>
                  </span>

                  <div className="flex shrink-0 items-center gap-1">
                    <a
                      href={surface.path}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Mở ${surface.label} trong tab mới`}
                      title="Mở tab mới"
                      className={cn(
                        'inline-flex h-7 w-7 items-center justify-center rounded-nt-control text-nt-ink-muted transition-colors hover:bg-nt-well hover:text-nt-brand',
                        focusRing('default')
                      )}
                    >
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </a>

                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      aria-label={`Sao chép liên kết ${surface.label}`}
                      title={isCopied ? 'Đã sao chép' : 'Sao chép liên kết'}
                      onClick={() =>
                        void handleCopySurfaceLink(surface.key, surface.path, surface.label)
                      }
                      className={cn(
                        'h-7 w-7 px-0 text-nt-ink-muted hover:bg-nt-well hover:text-nt-brand',
                        isCopied && 'text-nt-moss-ink'
                      )}
                    >
                      {isCopied ? (
                        <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                      )}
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
                'mt-2 rounded-nt-control border px-2 py-1.5 text-[11px] font-medium',
                copyFeedback.status === 'error'
                  ? 'border-nt-crimson-border bg-nt-crimson-wash text-nt-crimson-ink'
                  : 'border-nt-moss-border bg-nt-moss-wash text-nt-moss-ink'
              )}
            >
              {copyFeedback.message}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
