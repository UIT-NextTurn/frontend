'use client';

import { Menu, PanelLeftClose, PanelLeftOpen, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useCallback, useId, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Drawer, DrawerClose, DrawerContent, DrawerTitle } from '@/components/ui/drawer';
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
  badge?: number | string | null;
  badgeDataAttr?: boolean;
}

export interface PortalNavGroup {
  id: string;
  label?: string;
  items: PortalNavItem[];
}

export type PortalShellVariant = 'operational' | 'platform';

interface PortalShellPreset {
  shellClassName: string;
  railClassName: string;
  railHeaderBorderClassName: string;
  railFooterBorderClassName: string;
  mobileBarClassName: string;
  mobileBarButtonClassName: string;
  collapseButtonClassName?: string;
  navListClassName: string;
  navItemBaseClassName: string;
  navItemActiveClassName: string;
  navItemInactiveClassName: string;
  navItemIndicatorClassName?: string;
  navGroupLabelClassName?: string;
  navGroupDividerClassName?: string;
  badgeClassName?: string;
  contentColumnClassName: string;
  mainClassName?: string;
}

const PORTAL_SHELL_PRESETS: Record<PortalShellVariant, PortalShellPreset> = {
  operational: {
    shellClassName: 'bg-nt-paper text-nt-ink',
    railClassName: 'border-r border-nt-rule bg-nt-rail-tenant text-nt-on-brand',
    railHeaderBorderClassName: 'border-nt-on-brand/15',
    railFooterBorderClassName: 'border-nt-on-brand/15',
    mobileBarClassName: 'border-nt-rule bg-nt-rail-tenant text-nt-on-brand',
    mobileBarButtonClassName: 'text-nt-on-brand/80 hover:bg-nt-on-brand/10 hover:text-nt-on-brand',
    collapseButtonClassName: 'text-nt-on-brand/80 hover:bg-nt-on-brand/10 hover:text-nt-on-brand',
    navListClassName: 'px-2 py-3',
    navItemBaseClassName: 'text-xs',
    navItemActiveClassName: 'bg-nt-brand text-nt-on-brand font-semibold',
    navItemInactiveClassName: 'text-nt-on-brand/80 hover:bg-nt-on-brand/10 hover:text-nt-on-brand',
    navItemIndicatorClassName: 'bg-nt-brand-border',
    navGroupLabelClassName: 'text-nt-on-brand/60',
    navGroupDividerClassName: 'border-nt-on-brand/15',
    contentColumnClassName: 'overflow-x-auto bg-nt-paper',
  },
  platform: {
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
  },
};

export interface PortalShellProps {
  /** Required accessible name for the sidebar `<aside>` landmark. */
  asideLabel: string;
  /** Accessible name for the primary `<nav>` landmark inside the rail. */
  navLabel: string;
  /** Navigation groups (use a single group without `label` for flat navigation). */
  navGroups: PortalNavGroup[];
  /** Visual preset matching the portal's surface tokens. */
  variant: PortalShellVariant;
  /** Optional `data-mode` attribute applied to the outer shell container. */
  dataMode?: string;
  /** Expanded desktop rail width class (default `'w-[220px]'`). */
  expandedWidthClassName?: string;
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
  /** Optional global banner rendered above `<main>` (e.g. Platform Governance header). */
  topBanner?: ReactNode;
  children: ReactNode;
}

function PortalNavContent({
  navLabel,
  navGroups,
  preset,
  collapsed,
  onNavigate,
}: {
  navLabel: string;
  navGroups: PortalNavGroup[];
  preset: PortalShellPreset;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const hasMultipleGroups = navGroups.length > 1 || navGroups.some((group) => Boolean(group.label));

  return (
    <nav aria-label={navLabel} className={cn('flex-1 overflow-y-auto', preset.navListClassName)}>
      <div className={hasMultipleGroups ? 'space-y-4' : undefined}>
        {navGroups.map((group) => (
          <div key={group.id} className={hasMultipleGroups ? 'space-y-1' : undefined}>
            {group.label ? (
              !collapsed ? (
                <p
                  className={cn(
                    'px-2 pb-1 text-[11px] font-semibold tracking-wide',
                    preset.navGroupLabelClassName
                  )}
                >
                  {group.label}
                </p>
              ) : (
                <div
                  className={cn('mx-2 my-1 border-t', preset.navGroupDividerClassName)}
                  aria-hidden="true"
                />
              )
            ) : null}

            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;

                if (item.disabled) {
                  return (
                    <li key={item.id}>
                      <span
                        title={collapsed ? `${item.label} (Sắp ra mắt)` : 'Tính năng sắp ra mắt'}
                        className={cn(
                          'flex cursor-not-allowed items-center rounded-nt-control text-xs font-medium text-nt-on-brand/40 select-none',
                          collapsed ? 'justify-center px-0 py-2.5' : 'gap-2.5 px-2.5 py-2'
                        )}
                      >
                        <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        <span className={collapsed ? 'sr-only' : 'truncate'}>
                          {item.label}
                          <span className="sr-only"> (Sắp ra mắt)</span>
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
                        preset.navItemBaseClassName,
                        collapsed
                          ? 'justify-center px-0 py-2.5'
                          : item.badge !== null && item.badge !== undefined
                            ? 'justify-between gap-2 px-3 py-2.5'
                            : 'gap-2.5 px-2.5 py-2',
                        active ? preset.navItemActiveClassName : preset.navItemInactiveClassName
                      )}
                    >
                      {active && preset.navItemIndicatorClassName ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            'absolute inset-y-1 left-0 w-0.5 rounded-full',
                            preset.navItemIndicatorClassName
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
                            preset.badgeClassName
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
  variant,
  dataMode,
  expandedWidthClassName = 'w-[220px]',
  collapsible = false,
  collapsed = false,
  onToggleCollapse,
  railHeader,
  railSubHeader,
  railFooter,
  topBanner,
  children,
}: PortalShellProps) {
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const drawerId = useId();
  const skipRestoreFocusRef = useRef(false);

  const preset = PORTAL_SHELL_PRESETS[variant];
  const isDesktopCollapsed = collapsible && collapsed;

  const handleMobileDrawerOpenChange = useCallback((nextOpen: boolean) => {
    if (nextOpen) {
      skipRestoreFocusRef.current = false;
    }
    setMobileDrawerOpen(nextOpen);
  }, []);

  const handleMobileNavigate = useCallback(() => {
    skipRestoreFocusRef.current = true;
    setMobileDrawerOpen(false);
  }, []);

  return (
    <div
      data-mode={dataMode}
      className={cn(
        'flex min-h-screen w-full print:block print:min-h-0 print:bg-nt-surface',
        preset.shellClassName
      )}
    >
      <SkipLink href="#main-content" className="print:hidden" />

      {/* Desktop Navigation Rail (hidden below md / 768px) */}
      <aside
        aria-label={asideLabel}
        data-collapsed={collapsible ? (isDesktopCollapsed ? 'true' : 'false') : undefined}
        className={cn(
          'hidden shrink-0 flex-col md:sticky md:top-0 md:z-30 md:flex md:h-screen print:hidden',
          preset.railClassName,
          collapsible
            ? cn(
                'transition-[width] duration-150 motion-reduce:transition-none',
                isDesktopCollapsed ? 'w-[56px]' : expandedWidthClassName
              )
            : expandedWidthClassName
        )}
      >
        <div
          className={cn(
            'flex items-center border-b',
            preset.railHeaderBorderClassName,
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
              className={cn('shrink-0', preset.collapseButtonClassName)}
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
          preset={preset}
          collapsed={isDesktopCollapsed}
        />

        <div className={cn('border-t', preset.railFooterBorderClassName)}>
          {railFooter({ collapsed: isDesktopCollapsed })}
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer (below md / 768px) */}
      <Drawer open={mobileDrawerOpen} onOpenChange={handleMobileDrawerOpenChange}>
        <DrawerContent
          id={drawerId}
          side="left"
          data-mode={dataMode}
          aria-describedby={undefined}
          showCloseButton={false}
          overlayClassName="z-40 bg-nt-ink/50 md:hidden print:hidden"
          overlayProps={{ 'data-testid': 'portal-drawer-backdrop' }}
          onCloseAutoFocus={(event) => {
            if (skipRestoreFocusRef.current) {
              skipRestoreFocusRef.current = false;
              event.preventDefault();
            }
          }}
          className={cn(
            'w-[260px] max-w-[85vw] border-r-0 shadow-nt-modal md:hidden print:hidden',
            preset.railClassName
          )}
        >
          <DrawerTitle className="sr-only">{asideLabel}</DrawerTitle>
          <div
            className={cn(
              'flex h-14 items-center justify-between gap-2 border-b px-3',
              preset.railHeaderBorderClassName
            )}
          >
            {railHeader({ collapsed: false })}
            <DrawerClose asChild>
              <Button
                type="button"
                variant="ghost"
                focusTone="inverse"
                size="icon"
                aria-label="Đóng menu điều hướng"
                className={cn('h-11 w-11 shrink-0', preset.mobileBarButtonClassName)}
              >
                <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
              </Button>
            </DrawerClose>
          </div>

          {railSubHeader ? railSubHeader({ collapsed: false }) : null}

          <PortalNavContent
            navLabel={navLabel}
            navGroups={navGroups}
            preset={preset}
            collapsed={false}
            onNavigate={handleMobileNavigate}
          />

          <div className={cn('border-t', preset.railFooterBorderClassName)}>
            {railFooter({ collapsed: false })}
          </div>
        </DrawerContent>
      </Drawer>

      {/* Main Content Column */}
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col print:block print:overflow-visible print:bg-nt-surface',
          preset.contentColumnClassName
        )}
      >
        {/* Mobile Top Header Bar (below md / 768px) */}
        <div
          className={cn(
            'flex h-14 shrink-0 items-center gap-2 border-b px-3 md:hidden print:hidden',
            preset.mobileBarClassName
          )}
        >
          <Button
            type="button"
            variant="ghost"
            focusTone="inverse"
            size="icon"
            aria-label="Mở menu điều hướng"
            aria-expanded={mobileDrawerOpen}
            aria-controls={drawerId}
            onClick={() => handleMobileDrawerOpenChange(true)}
            className={cn('h-11 w-11 shrink-0', preset.mobileBarButtonClassName)}
          >
            <Menu className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
          </Button>
          <span className="truncate text-sm font-semibold tracking-tight">NextTurn</span>
        </div>

        {topBanner ? <div className="print:hidden">{topBanner}</div> : null}

        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            'flex min-w-0 flex-1 flex-col focus:outline-none print:block',
            preset.mainClassName
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
