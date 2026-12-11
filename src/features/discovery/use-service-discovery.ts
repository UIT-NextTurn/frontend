'use client';

import { useQuery } from '@tanstack/react-query';

import { fetchBookingPolicy, fetchPublicServices } from './discovery-api';

export const discoveryQueryKeys = {
  services: (tenantSlug: string) => ['tenant-discovery', tenantSlug, 'services'] as const,
  bookingPolicy: (tenantSlug: string) =>
    ['tenant-discovery', tenantSlug, 'booking-policy'] as const,
};

/**
 * Loads the public Service catalog and booking policy for one Tenant. Both
 * queries are independent so a policy outage never hides bookable Services.
 */
export function useServiceDiscovery(tenantSlug: string) {
  const servicesQuery = useQuery({
    queryKey: discoveryQueryKeys.services(tenantSlug),
    queryFn: () => fetchPublicServices(tenantSlug),
  });

  const bookingPolicyQuery = useQuery({
    queryKey: discoveryQueryKeys.bookingPolicy(tenantSlug),
    queryFn: () => fetchBookingPolicy(tenantSlug),
  });

  return { servicesQuery, bookingPolicyQuery };
}
