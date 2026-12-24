import { notFound } from 'next/navigation';

/**
 * Catch-all route inside the Platform Governance console so unmatched sub-paths
 * under `/admin/*` render the Platform Governance `not-found.tsx` boundary
 * inside `PlatformGovernanceShell`.
 */
export default function AdminConsoleCatchAllNotFoundPage() {
  notFound();
}
