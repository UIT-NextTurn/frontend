import type { PublicService } from './discovery.schemas';

/**
 * Filters Services by a keyword that matches either the display name or the
 * Service code, ignoring case and surrounding whitespace.
 */
export function filterServicesByKeyword(
  services: readonly PublicService[],
  keyword: string
): PublicService[] {
  const normalizedKeyword = keyword.trim().toLocaleLowerCase('vi');
  if (normalizedKeyword === '') {
    return [...services];
  }

  return services.filter((service) => {
    const name = service.serviceName.toLocaleLowerCase('vi');
    const code = service.serviceCode.toLocaleLowerCase('vi');
    return name.includes(normalizedKeyword) || code.includes(normalizedKeyword);
  });
}
