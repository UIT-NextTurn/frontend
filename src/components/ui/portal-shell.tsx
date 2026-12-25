'use client';

import { Menu, PanelLeftClose, PanelLeftOpen, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { SkipLink } from '@/components/ui/skip-link';
import { focusRing } from '@/lib/focus-ring';
import { cn } from '@/lib/utils';

export interface PortalNavItem {
  id: string;
  href: string;
  label: string;
  icon: LucideIcon;
  active?: boolean;
  disabled?: boolean;
  disabledHint?: string;
  badge?: number | string | null;
  badgeDataAttr?: boolean;
}

export interface PortalNavGroup {
  id: string;
  label?: string;
  items: PortalNavItem[];
}

export interface PortalShellTheme {
  shellClassName: string;
  railClassName: string;
  railHeaderBorderClassName: string;
  railFooterBorderClassName: string;
  mobileBarClassName: string;
  mobileBarButtonClassName: string;
  collapseButtonClassName?: string;
  navListClassName?: string;
  navItemBaseClassName?: string;
  navItemActiveClassName: string;
  navItemInactiveClassName: string;
  navItemDisabledClassName?: string;
  navItemIndicatorClassName?: string;
  navGroupLabelClassName?: string;
  navGroupDividerClassName?: string;
  badgeClassName?: string;
  contentColumnClassName?: string;
  mainClassName?: string;
}

export interface PortalShellProps {
  /** Required accessible name for the sidebar `<aside>` landmark. */
  asideLabel: string;
  /** Accessible name for the primary `<nav>` landmark inside the rail. */
  navLabel: string;
  /** Navigation groups (use a single group without `label` for flat navigation). */
  navGroups: PortalNavGroup[];
  /** Visual token classes preserving each portal's identity. */
  theme: PortalShellTheme;
  /** Optional `data-mode` attribute applied to the outer shell container. */
  dataMode?: string;
  /** Expanded desktop rail width class (default `'w-[220px]'`). */
  expandedWidthClassName?: string;
  /** Collapsed desktop rail width class (default `'w-[56px]'`). */
  collapsedWidthClassName?: string;
  /** Whether the desktop rail supports collapsing. */
  collapsible?: boolean;
  /** Current desktop collapsed state (only applied when `collapsible` is true). */
  collapsed?: boolean;
  /** Handler invoked when toggling desktop rail collapse. */
  onToggleCollapse?: () => void;
  /** Brand header slot rendered at the top of the rail. */
  railHeader: (context: { collapsed: boolean }) => ReactNode;
  /** Optional sub-header slot rendered below the rail header (e.g. facility badge). */
  railSubHeader?: (context: { collapsed: boolean }) => ReactNode;
  /** Footer slot rendered at the bottom of the rail (e.g. account info + LogoutButton). */
  railFooter: (context: { collapsed: boolean }) => ReactNode;
  /** Optional label shown in the mobile (<768px) header bar. */
  mobileHeaderTitle?: string;
  /** Optional global banner rendered above `<main>` (e.g. Platform Governance header). */
  topBanner?: ReactNode;
  /** Optional override for the skip-to-main-content link label. */
  skipLinkLabel?: string;
  /** Target id for `<main>` (default `'main-content'`). */
  mainId?: string;
  children: ReactNode;
}

function PortalNavContent({
  navLabel,
  navGroups,
  theme,
  collapsed,
  onNavigate,
}: {
  navLabel: string;
  navGroups: PortalNavGroup[];
  theme: PortalShellTheme;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const hasMultipleGroups = navGroups.length > 1 || navGroups.some((group) => Boolean(group.label));

  return (
    <nav aria-label={navLabel} className={cn('flex-1 overflow-y-auto', theme.navListClassName)}>
      <div className={hasMultipleGroups ? 'space-y-4' : undefined}>
        {navGroups.map((group) => (
          <div key={group.id} className={hasMultipleGroups ? 'space-y-1' : undefined}>
            {group.label ? (
              !collapsed ? (
                <p
                  className={cn(
                    'px-2 pb-1 text-[11px] font-semibold tracking-wide',
                    theme.navGroupLabelClassName
                  )}
                >
                  {group.label}
                </p>
              ) : (
                <div
                  className={cn('mx-2 my-1 border-t', theme.navGroupDividerClassName)}
                  aria-hidden="true"
                />
              )
            ) : null}

            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;

                if (item.disabled) {
                  const hint = item.disabledHint ?? 'Sắp ra mắt';
                  return (
                    <li key={item.id}>
                      <span
                        title={
                          collapsed ? `${item.label} (${hint})` : `Tính năng ${hint.toLowerCase()}`
                        }
                        className={cn(
                          'flex cursor-not-allowed items-center rounded-nt-control text-xs font-medium select-none',
                          theme.navItemDisabledClassName ?? 'text-nt-on-brand/40',
                          collapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-2.5 py-2'
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        <span className={collapsed ? 'sr-only' : 'truncate'}>
                          {item.label}
                          <span className="sr-only"> ({hint})</span>
                        </span>
                      </span>
                    </li>
                  );
                }

                const active = Boolean(item.active);

                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      title={collapsed ? item.label : undefined}
                      onClick={onNavigate}
                      className={cn(
                        'group relative flex items-center rounded-nt-control font-medium transition-colors',
                        focusRing('inverse'),
                        theme.navItemBaseClassName ?? 'text-xs',
                        collapsed
                          ? 'justify-center px-0 py-2.5'
                          : item.badge !== null && item.badge !== undefined
                            ? 'justify-between gap-2 px-3 py-2.5'
                            : 'gap-2.5 px-2.5 py-2',
                        active ? theme.navItemActiveClassName : theme.navItemInactiveClassName
                      )}
                    >
                      {active && theme.navItemIndicatorClassName ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            'absolute inset-y-1 left-0 w-0.5 rounded-full',
                            theme.navItemIndicatorClassName
                          )}
                        />
                      ) : null}
                      <span
                        className={cn(
                          'flex min-w-0 items-center',
                          collapsed ? 'justify-center' : 'gap-2.5'
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        <span className={collapsed ? 'sr-only' : 'truncate'}>{item.label}</span>
                      </span>
                      {!collapsed && item.badge !== null && item.badge !== undefined ? (
                        <span
                          data-pending-badge={item.badgeDataAttr ? 'true' : undefined}
                          className={cn(
                            'font-tabular rounded-full px-2 py-0.5 text-xs font-bold',
                            theme.badgeClassName
                          )}
                        >
                          {item.badge}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}

/**
 * Shared accessible portal layout shell used by Counter, Tenant Admin, and
 * Platform Governance portals. Provides a keyboard SkipLink targeting
 * `<main id="main-content" tabIndex={-1}>`, a desktop navigation rail (with
 * optional collapse that keeps labels accessible via `sr-only`), and a
 * responsive slide-over drawer below the `md:` (768px) breakpoint.
 */
export function PortalShell({
  asideLabel,
  navLabel,
  navGroups,
  theme,
  dataMode,
  expandedWidthClassName = 'w-[220px]',
  collapsedWidthClassName = 'w-[56px]',
  collapsible = false,
  collapsed = false,
  onToggleCollapse,
  railHeader,
  railSubHeader,
  railFooter,
  mobileHeaderTitle = 'NextTurn',
  topBanner,
  skipLinkLabel,
  mainId = 'main-content',
  children,
}: PortalShellProps) {
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const drawerId = useId();
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileCloseRef = useRef<HTMLButtonElement>(null);

  const isDesktopCollapsed = collapsible && collapsed;

  const closeMobileDrawer = useCallback((restoreFocus = true) => {
    setMobileDrawerOpen(false);
    if (restoreFocus) {
      mobileTriggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!mobileDrawerOpen) {
      return;
    }

    mobileCloseRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeMobileDrawer(true);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileDrawerOpen, closeMobileDrawer]);

  return (
    <div data-mode={dataMode} className={cn('flex min-h-screen w-full', theme.shellClassName)}>
      <SkipLink href={`#${mainId}`} label={skipLinkLabel} />

      {/* Desktop Navigation Rail (hidden below md / 768px) */}
      <aside
        aria-label={asideLabel}
        data-collapsed={collapsible ? (isDesktopCollapsed ? 'true' : 'false') : undefined}
        className={cn(
          'hidden shrink-0 flex-col md:sticky md:top-0 md:flex md:h-screen',
          theme.railClassName,
          collapsible
            ? cn(
                'transition-[width] duration-150 motion-reduce:transition-none',
                isDesktopCollapsed ? collapsedWidthClassName : expandedWidthClassName
              )
            : expandedWidthClassName
        )}
      >
        <div
          className={cn(
            'flex items-center border-b',
            theme.railHeaderBorderClassName,
            collapsible
              ? cn('h-14 px-3', isDesktopCollapsed ? 'justify-center' : 'justify-between gap-2')
              : 'gap-2.5 px-5 py-4'
          )}
        >
          {railHeader({ collapsed: isDesktopCollapsed })}

          {collapsible && onToggleCollapse ? (
            <Button
              type="button"
              variant="ghost"
              focusTone="inverse"
              size="icon"
              onClick={onToggleCollapse}
              aria-expanded={!isDesktopCollapsed}
              aria-label={
                isDesktopCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'
              }
              title={isDesktopCollapsed ? 'Mở rộng thanh điều hướng' : 'Thu gọn thanh điều hướng'}
              className={cn('shrink-0', theme.collapseButtonClassName)}
            >
              {isDesktopCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              )}
            </Button>
          ) : null}
        </div>

        {railSubHeader ? railSubHeader({ collapsed: isDesktopCollapsed }) : null}

        <PortalNavContent
          navLabel={navLabel}
          navGroups={navGroups}
          theme={theme}
          collapsed={isDesktopCollapsed}
        />

        <div className={cn('border-t', theme.railFooterBorderClassName)}>
          {railFooter({ collapsed: isDesktopCollapsed })}
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer (below md / 768px) */}
      {mobileDrawerOpen ? (
        <>
          <div
            data-testid="portal-drawer-backdrop"
            aria-hidden="true"
            onClick={() => closeMobileDrawer(true)}
            className="fixed inset-0 z-40 bg-nt-ink/50 md:hidden"
          />
          <div
            id={drawerId}
            role="dialog"
            aria-modal="true"
            aria-label={asideLabel}
            className={cn(
              'fixed inset-y-0 left-0 z-50 flex w-[260px] max-w-[85vw] flex-col shadow-nt-modal md:hidden',
              theme.railClassName
            )}
          >
            <div
              className={cn(
                'flex h-14 items-center justify-between gap-2 border-b px-3',
                theme.railHeaderBorderClassName
              )}
            >
              {railHeader({ collapsed: false })}
              <Button
                ref={mobileCloseRef}
                type="button"
                variant="ghost"
                focusTone="inverse"
                size="icon"
                onClick={() => closeMobileDrawer(true)}
                aria-label="Đóng menu điều hướng"
                className={cn('h-11 w-11 shrink-0', theme.mobileBarButtonClassName)}
              >
                <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </div>

            {railSubHeader ? railSubHeader({ collapsed: false }) : null}

            <PortalNavContent
              navLabel={navLabel}
              navGroups={navGroups}
              theme={theme}
              collapsed={false}
              onNavigate={() => closeMobileDrawer(false)}
            />

            <div className={cn('border-t', theme.railFooterBorderClassName)}>
              {railFooter({ collapsed: false })}
            </div>
          </div>
        </>
      ) : null}

      {/* Main Content Column */}
      <div className={cn('flex min-w-0 flex-1 flex-col', theme.contentColumnClassName)}>
        {/* Mobile Top Header Bar (below md / 768px) */}
        <div
          className={cn(
            'flex h-14 shrink-0 items-center gap-2 border-b px-3 md:hidden',
            theme.mobileBarClassName
          )}
        >
          <Button
            ref={mobileTriggerRef}
            type="button"
            variant="ghost"
            focusTone="inverse"
            size="icon"
            aria-label="Mở menu điều hướng"
            aria-expanded={mobileDrawerOpen}
            aria-controls={drawerId}
            onClick={() => setMobileDrawerOpen(true)}
            className={cn('h-11 w-11 shrink-0', theme.mobileBarButtonClassName)}
          >
            <Menu className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </Button>
          <span className="truncate text-sm font-semibold tracking-tight">{mobileHeaderTitle}</span>
        </div>

        {topBanner}

        <main
          id={mainId}
          tabIndex={-1}
          className={cn('flex min-w-0 flex-1 flex-col focus:outline-none', theme.mainClassName)}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
