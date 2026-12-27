export type CustomerWebNavKey = 'services' | 'book' | 'tickets' | 'account';

export type CustomerWebShellMode = 'browse' | 'focused';

export interface CustomerWebNavItem {
  key: CustomerWebNavKey;
  label: string;
  href: string;
}

export interface CustomerFocusedContext {
  parentLabel: string;
  parentHref: string;
  contextLabel: string;
}

function normalizePath(path: string): string {
  const withoutQuery = path.split('?')[0]?.split('#')[0] ?? '';
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery;
}

function getCandidateBases(tenantSlug: string): string[] {
  return Array.from(new Set([`/${encodeURIComponent(tenantSlug)}`, `/${tenantSlug}`]));
}

function extractTenantSubpath(pathname: string, tenantSlug: string): string | null {
  const normalizedPathname = normalizePath(pathname);
  if (!normalizedPathname) {
    return null;
  }

  for (const base of getCandidateBases(tenantSlug)) {
    if (normalizedPathname === base) {
      return '';
    }
    if (normalizedPathname.startsWith(`${base}/`)) {
      return normalizedPathname.slice(base.length);
    }
  }

  return null;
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
  const subpath = extractTenantSubpath(pathname, tenantSlug);
  if (subpath === null) {
    return false;
  }

  switch (key) {
    case 'services':
      return subpath === '';
    case 'book':
      return (
        subpath === '/book' ||
        subpath.startsWith('/book/') ||
        subpath === '/appointments' ||
        subpath.startsWith('/appointments/')
      );
    case 'tickets':
      return (
        subpath === '/tickets' ||
        subpath.startsWith('/tickets/') ||
        subpath === '/check-in' ||
        subpath.startsWith('/check-in/') ||
        subpath === '/feedback' ||
        subpath.startsWith('/feedback/')
      );
    case 'account':
      return subpath === '/account' || subpath.startsWith('/account/');
  }
}

/**
 * Resolves the contextual back destination and concise mobile sub-header label
 * for task-focused Customer routes (`/check-in`, `/tickets/[code]`,
 * `/appointments/*`, `/feedback/[token]`). Returns `null` for `browse` routes.
 */
export function resolveCustomerFocusedContext(
  pathname: string,
  tenantSlug: string
): CustomerFocusedContext | null {
  const subpath = extractTenantSubpath(pathname, tenantSlug);
  if (!subpath) {
    return null;
  }

  const encodedBase = `/${encodeURIComponent(tenantSlug)}`;

  if (subpath === '/check-in' || subpath.startsWith('/check-in/')) {
    return {
      parentLabel: 'Phiếu thứ tự',
      parentHref: `${encodedBase}/tickets/recover`,
      contextLabel: 'Điểm tiếp đón',
    };
  }

  if (
    subpath.startsWith('/tickets/') &&
    subpath !== '/tickets/recover' &&
    !subpath.startsWith('/tickets/recover/')
  ) {
    return {
      parentLabel: 'Phiếu thứ tự',
      parentHref: `${encodedBase}/tickets/recover`,
      contextLabel: 'Theo dõi phiếu',
    };
  }

  if (subpath === '/appointments/lookup' || subpath.startsWith('/appointments/lookup/')) {
    return {
      parentLabel: 'Đặt lịch',
      parentHref: `${encodedBase}/book`,
      contextLabel: 'Tra cứu lịch hẹn',
    };
  }

  if (subpath === '/appointments' || subpath.startsWith('/appointments/')) {
    return {
      parentLabel: 'Đặt lịch',
      parentHref: `${encodedBase}/book`,
      contextLabel: 'Chi tiết lịch hẹn',
    };
  }

  if (subpath === '/feedback' || subpath.startsWith('/feedback/')) {
    return {
      parentLabel: 'Phiếu thứ tự',
      parentHref: `${encodedBase}/tickets/recover`,
      contextLabel: 'Đánh giá',
    };
  }

  return null;
}

/**
 * Derives whether a public Customer route uses the full 4-tab `browse` mobile
 * shell or the distraction-free `focused` shell with a contextual sub-header.
 */
export function resolveCustomerWebShellMode(
  pathname: string,
  tenantSlug: string
): CustomerWebShellMode {
  return resolveCustomerFocusedContext(pathname, tenantSlug) ? 'focused' : 'browse';
}
