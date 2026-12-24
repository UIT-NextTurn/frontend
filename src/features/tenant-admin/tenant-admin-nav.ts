import {
  TENANT_ADMIN_NAV_GROUP_DEFINITIONS,
  TENANT_ADMIN_ROUTE_REGISTRY,
  buildTenantAdminRouteHref,
  type TenantAdminNavGroupId,
  type TenantAdminNavIcon,
} from './tenant-admin-route-registry';

export type { TenantAdminNavGroupId, TenantAdminNavIcon };

export interface TenantAdminNavItem {
  id: string;
  label: string;
  href: string;
  icon: TenantAdminNavIcon;
  exact?: boolean;
  disabled?: boolean;
}

export interface TenantAdminNavGroup {
  id: TenantAdminNavGroupId;
  label: string;
  items: TenantAdminNavItem[];
}

/**
 * Builds the three-group navigation structure for the Tenant Administrator
 * Operational rail from the shared route registry.
 */
export function buildTenantAdminNavGroups(tenantSlug: string): TenantAdminNavGroup[] {
  return TENANT_ADMIN_NAV_GROUP_DEFINITIONS.map((group) => ({
    id: group.id,
    label: group.label,
    items: TENANT_ADMIN_ROUTE_REGISTRY.filter((entry) => entry.group === group.id).map((entry) => ({
      id: entry.id,
      label: entry.label,
      href: buildTenantAdminRouteHref(tenantSlug, entry.segment),
      icon: entry.icon,
      exact: entry.exact,
      ...(entry.disabled ? { disabled: true } : {}),
    })),
  }));
}

function normalizePath(path: string): string {
  if (path.length > 1 && path.endsWith('/')) {
    return path.slice(0, -1);
  }
  return path;
}

/**
 * Determines whether a navigation item matches the active route pathname.
 */
export function isTenantAdminNavActive(pathname: string, item: TenantAdminNavItem): boolean {
  const current = normalizePath(pathname);
  const target = normalizePath(item.href);

  if (item.exact) {
    return current === target;
  }

  return current === target || current.startsWith(`${target}/`);
}
