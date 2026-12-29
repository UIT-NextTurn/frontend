/**
 * Centralized TanStack Query keys for Tenant Administrator screens.
 *
 * Keys are grouped under tenant-scoped entity prefixes so mutations on Services
 * or Tenant Staff can invalidate both primary tables and all dependent option
 * caches via prefix matching without cross-Tenant cache leaks.
 */
export const tenantAdminQueryKeys = {
  servicesPrefix: (tenantSlug: string) => ['tenant-admin', tenantSlug, 'services'] as const,
  servicesCatalog: (tenantSlug: string, queryParams: string) =>
    ['tenant-admin', tenantSlug, 'services', 'catalog', queryParams] as const,
  activeServicesForAssignment: (tenantSlug: string) =>
    ['tenant-admin', tenantSlug, 'services', 'active-for-assignment'] as const,
  servicesForSchedule: (tenantSlug: string) =>
    ['tenant-admin', tenantSlug, 'services', 'for-schedule'] as const,
  activeServicesForReception: (tenantSlug: string) =>
    ['tenant-admin', tenantSlug, 'services', 'active-for-reception'] as const,
  analyticsServiceOptions: (tenantSlug: string) =>
    ['tenant-admin', tenantSlug, 'services', 'analytics-options'] as const,
  feedbackServiceOptions: (tenantSlug: string) =>
    ['tenant-admin', tenantSlug, 'services', 'feedback-options'] as const,

  staffPrefix: (tenantSlug: string) => ['tenant-admin', tenantSlug, 'staff'] as const,
  staffDirectory: (tenantSlug: string, queryParams: string) =>
    ['tenant-admin', tenantSlug, 'staff', 'directory', queryParams] as const,
  servicePointsForSchedule: (tenantSlug: string) =>
    ['tenant-admin', tenantSlug, 'staff', 'service-points-for-schedule'] as const,
  analyticsStaffOptions: (tenantSlug: string) =>
    ['tenant-admin', tenantSlug, 'staff', 'analytics-options'] as const,
  feedbackProviderOptions: (tenantSlug: string) =>
    ['tenant-admin', tenantSlug, 'staff', 'feedback-provider-options'] as const,

  calendarSettings: (tenantSlug: string) =>
    ['tenant-admin', tenantSlug, 'calendar-settings'] as const,
};
