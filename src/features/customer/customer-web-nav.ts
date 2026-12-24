export type CustomerWebNavKey = 'services' | 'book' | 'tickets' | 'account';

export interface CustomerWebNavItem {
  key: CustomerWebNavKey;
  label: string;
  href: string;
}

function normalizePath(path: string): string {
  const withoutQuery = path.split('?')[0]?.split('#')[0] ?? '';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery;
}

/**
 * Builds the four primary Vietnamese customer navigation destinations for a
 * Tenant's public web routes, always URL-encoding `tenantSlug`.
 */
export function buildCustomerWebNavItems(tenantSlug: string): CustomerWebNavItem[] {
  const basePath = `/${encodeURIComponent(tenantSlug)}`;

  return [
    {
      key: 'services',
      label: 'Dịch vụ',
      href: basePath,
    },
    {
      key: 'book',
      label: 'Đặt lịch',
      href: `${basePath}/book`,
    },
    {
      key: 'tickets',
      label: 'Phiếu thứ tự',
      href: `${basePath}/tickets/recover`,
    },
    {
      key: 'account',
      label: 'Tài khoản',
      href: `${basePath}/account`,
    },
  ];
}

/**
 * Determines whether a primary customer navigation destination matches the
 * current pathname, supporting both encoded and raw tenant slugs.
 */
export function isCustomerWebNavActive(
  pathname: string,
  tenantSlug: string,
  key: CustomerWebNavKey
): boolean {
  const normalizedPathname = normalizePath(pathname);
  if (!normalizedPathname) {
    return false;
  }

  const candidateBases = Array.from(
    new Set([`/${encodeURIComponent(tenantSlug)}`, `/${tenantSlug}`])
  );

  return candidateBases.some((base) => {
    switch (key) {
      case 'services':
        return normalizedPathname === base;
      case 'book':
        return (
          normalizedPathname === `${base}/book` || normalizedPathname.startsWith(`${base}/book/`)
        );
      case 'tickets':
        return (
          normalizedPathname === `${base}/tickets` ||
          normalizedPathname.startsWith(`${base}/tickets/`)
        );
      case 'account':
        return (
          normalizedPathname === `${base}/account` ||
          normalizedPathname.startsWith(`${base}/account/`)
        );
    }
  });
}
