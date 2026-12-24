import { notFound } from 'next/navigation';

/**
 * Catch-all route inside `/[tenantSlug]/*` so unknown sub-paths resolve to the
 * Customer-mode `src/app/[tenantSlug]/not-found.tsx` boundary.
 */
export default function TenantCatchAllNotFoundPage() {
  notFound();
}
