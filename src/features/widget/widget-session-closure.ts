const closureTokensByTenant = new Map<string, string>();

/**
 * Stores an in-memory Widget closure token strictly inside a module-private
 * JavaScript Map without touching browser storage or global window state.
 */
export function setWidgetClosureToken(tenantSlug: string, token: string | null): void {
  const trimmed = token?.trim();
  if (!trimmed) {
    closureTokensByTenant.delete(tenantSlug);
    return;
  }

  closureTokensByTenant.set(tenantSlug, trimmed);
}

/**
 * Reads the in-memory Widget closure token for a Tenant when cookies are blocked.
 */
export function getWidgetClosureToken(tenantSlug: string): string | null {
  return closureTokensByTenant.get(tenantSlug) ?? null;
}

/**
 * Clears the in-memory Widget closure token for a Tenant.
 */
export function clearWidgetClosureToken(tenantSlug: string): void {
  closureTokensByTenant.delete(tenantSlug);
}
