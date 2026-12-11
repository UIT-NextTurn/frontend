import type { PublicService } from './discovery.schemas';

/**
 * Keeps only bookable Services. The public catalog endpoint may return
 * INACTIVE Services, so discovery filters them out before rendering.
 */
export function filterActiveServices(services: readonly PublicService[]): PublicService[] {
  return services.filter((service) => service.status === 'ACTIVE');
}
