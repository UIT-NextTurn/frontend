export type CounterNavIcon = 'console' | 'intake' | 'qr';

export interface CounterNavItem {
  id: 'console' | 'intake' | 'qr';
  label: string;
  href: string;
  icon: CounterNavIcon;
  exact?: boolean;
}

/**
 * Builds the three Counter Staff Operational rail links for the active Tenant.
 */
export function buildCounterNavItems(tenantSlug: string): CounterNavItem[] {
  const base = `/${encodeURIComponent(tenantSlug)}/counter`;

  return [
    {
      id: 'console',
      label: 'Bảng điều phối',
      href: base,
      icon: 'console',
      exact: true,
    },
    {
      id: 'intake',
      label: 'Tiếp nhận tại quầy',
      href: `${base}/intake`,
      icon: 'intake',
    },
    {
      id: 'qr',
      label: 'Màn hình QR',
      href: `${base}/qr`,
      icon: 'qr',
    },
  ];
}

function normalizePath(path: string): string {
  if (path.length > 1 && path.endsWith('/')) {
    return path.slice(0, -1);
  }
  return path;
}

/**
 * Determines whether a Counter navigation item matches the active pathname.
 */
export function isCounterNavActive(pathname: string, item: CounterNavItem): boolean {
  const current = normalizePath(pathname);
  const target = normalizePath(item.href);

  if (item.exact) {
    return current === target;
  }

  return current === target || current.startsWith(`${target}/`);
}
