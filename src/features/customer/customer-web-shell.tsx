'use client';

import {
  ArrowLeft,
  BuildingComplex,
  CalendarPlus,
  LayoutGrid,
  Ticket,
  User,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import * as NextNavigation from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { PortalContainerProvider } from '@/components/ui/portal-container-context';
import { SkipLink } from '@/components/ui/skip-link';
import {
  buildCustomerWebNavItems,
  isCustomerWebNavActive,
  resolveCustomerFocusedContext,
  resolveCustomerWebShellMode,
  type CustomerFocusedContext,
  type CustomerWebNavKey,
  type CustomerWebShellMode,
} from '@/features/customer/customer-web-nav';
import { CustomerWebShellContext } from '@/features/customer/customer-web-shell-context';
import { useStickyHeightToken } from '@/lib/a11y/use-sticky-height-token';
import { focusRing } from '@/lib/focus-ring';
import { cn } from '@/lib/utils';

const NAV_ICON_MAP: Record<CustomerWebNavKey, LucideIcon> = {
  services: LayoutGrid,
  book: CalendarPlus,
  tickets: Ticket,
  account: User,
};

export type CustomerWebShellPresentation = 'web' | 'widget';

export interface CustomerWebShellProps {
  tenantSlug: string;
  tenantName: string;
  tenantLogo?: string | null;
  presentation?: CustomerWebShellPresentation;
  mode?: CustomerWebShellMode;
  children: ReactNode;
}

function useSafePathname(): string {
  const pathnameHook =
    typeof NextNavigation.usePathname === 'function' ? NextNavigation.usePathname : () => null;
  return pathnameHook() ?? '';
}

function useSafePresentationParam(): string | null {
  const searchParamsHook =
    typeof NextNavigation.useSearchParams === 'function'
      ? NextNavigation.useSearchParams
      : () => null;
  return searchParamsHook()?.get('presentation') ?? null;
}

/**
 * Shared white-label navigation shell for public Customer web routes
 * (`presentation="web"`). Renders a sticky top header with desktop/tablet
 * navigation and either a fixed mobile bottom navigation bar (`browse` mode)
 * or a compact contextual mobile sub-header strip (`focused` mode). Never
 * renders chrome when `presentation="widget"` or `?presentation=widget`.
 */
export function CustomerWebShell({
  tenantSlug,
  tenantName,
  tenantLogo = null,
  presentation,
  mode,
  children,
}: CustomerWebShellProps) {
  const pathname = useSafePathname();
  const searchPresentation = useSafePresentationParam();
  const headerRef = useRef<HTMLElement>(null);
  const mobileNavRef = useRef<HTMLElement>(null);
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);

  const effectivePresentation: CustomerWebShellPresentation =
    presentation ?? (searchPresentation === 'widget' ? 'widget' : 'web');
  const isWeb = effectivePresentation === 'web';
  const effectiveMode: CustomerWebShellMode =
    mode ?? resolveCustomerWebShellMode(pathname, tenantSlug);
  const isBrowse = effectiveMode === 'browse';

  useStickyHeightToken(headerRef, '--nt-customer-header-height', { enabled: isWeb });
  useStickyHeightToken(mobileNavRef, '--nt-customer-bottom-bar-height', {
    enabled: isWeb && isBrowse,
  });

  useEffect(() => {
    if (!isWeb || isBrowse || typeof document === 'undefined') {
      return;
    }

    const root = document.documentElement;
    root.style.setProperty('--nt-customer-bottom-bar-height', '0px');
    return () => {
      root.style.removeProperty('--nt-customer-bottom-bar-height');
    };
  }, [isWeb, isBrowse]);

  if (!isWeb) {
    return <>{children}</>;
  }

  const encodedTenantHref = `/${encodeURIComponent(tenantSlug)}`;
  const navItems = buildCustomerWebNavItems(tenantSlug);
  const focusedContext: CustomerFocusedContext | null = !isBrowse
    ? (resolveCustomerFocusedContext(pathname, tenantSlug) ?? {
        parentLabel: 'Dịch vụ',
        parentHref: encodedTenantHref,
        contextLabel: '',
      })
    : null;

  return (
    <CustomerWebShellContext.Provider value={{ isInsideShell: true }}>
      <div
        data-customer-web-shell="true"
        data-shell-mode={effectiveMode}
        data-tenant-theme="customer"
        className="flex min-h-screen flex-col bg-nt-customer-canvas text-nt-ink"
      >
        <PortalContainerProvider container={portalContainer}>
          <SkipLink href="#main-content" />

          <header
            ref={headerRef}
            className="sticky top-0 z-30 border-b border-nt-rule bg-nt-customer-card/95 backdrop-blur-sm"
          >
            <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 py-2 sm:px-6">
              <Link
                href={encodedTenantHref}
                className={cn(
                  'inline-flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-nt-control px-1.5 py-1 text-left transition-colors hover:bg-nt-well',
                  focusRing()
                )}
              >
                {tenantLogo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={tenantLogo}
                    alt=""
                    aria-hidden="true"
                    className="h-7 w-7 shrink-0 rounded-nt-instrument object-contain"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-nt-instrument bg-nt-tenant-brand text-nt-tenant-brand-contrast"
                  >
                    <BuildingComplex className="h-4 w-4" strokeWidth={1.75} />
                  </span>
                )}
                <span className="truncate text-sm font-bold text-nt-ink sm:text-base">
                  {tenantName}
                </span>
              </Link>

              <nav aria-label="Điều hướng khách hàng" className="hidden items-center gap-1 sm:flex">
                {navItems.map((item) => {
                  const Icon = NAV_ICON_MAP[item.key];
                  const active = isCustomerWebNavActive(pathname, tenantSlug, item.key);
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'inline-flex min-h-[44px] items-center gap-2 rounded-nt-control px-3 py-2 text-sm font-semibold transition-colors',
                        focusRing(),
                        active
                          ? 'bg-nt-tenant-brand text-nt-tenant-brand-contrast'
                          : 'text-nt-ink-muted hover:bg-nt-well hover:text-nt-ink'
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>

            {focusedContext ? (
              <nav
                aria-label="Điều hướng ngữ cảnh"
                className="border-t border-nt-rule bg-nt-customer-card sm:hidden"
              >
                <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4">
                  <Link
                    href={focusedContext.parentHref}
                    className={cn(
                      '-ml-1.5 inline-flex min-h-[44px] items-center gap-1.5 rounded-nt-control px-1.5 py-1 text-sm font-semibold text-nt-tenant-brand-ink transition-colors hover:bg-nt-well',
                      focusRing()
                    )}
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>{focusedContext.parentLabel}</span>
                  </Link>
                  {focusedContext.contextLabel ? (
                    <span className="truncate text-xs font-medium text-nt-ink-muted">
                      {focusedContext.contextLabel}
                    </span>
                  ) : null}
                </div>
              </nav>
            ) : null}
          </header>

          <main
            id="main-content"
            tabIndex={-1}
            className={cn('flex-1 focus:outline-none', isBrowse && 'pb-24 sm:pb-0')}
          >
            {children}
          </main>

          {isBrowse ? (
            <nav
              ref={mobileNavRef}
              aria-label="Điều hướng nhanh"
              className="fixed inset-x-0 bottom-0 z-30 border-t border-nt-rule bg-nt-customer-card/95 backdrop-blur-sm sm:hidden"
            >
              <div className="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 py-1.5">
                {navItems.map((item) => {
                  const Icon = NAV_ICON_MAP[item.key];
                  const active = isCustomerWebNavActive(pathname, tenantSlug, item.key);
                  return (
                    <Link
                      key={item.key}
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-nt-control px-1 py-1.5 text-center text-[11px] font-semibold leading-tight transition-colors',
                        focusRing(),
                        active
                          ? 'bg-nt-tenant-brand text-nt-tenant-brand-contrast'
                          : 'text-nt-ink-muted hover:bg-nt-well hover:text-nt-ink'
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </nav>
          ) : null}
        </PortalContainerProvider>
        <div data-customer-portal-root="" ref={setPortalContainer} />
      </div>
    </CustomerWebShellContext.Provider>
  );
}
