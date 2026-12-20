import 'server-only';

import { tenantCodeSchema } from '@/features/auth/tenant-verify.schema';
import { parseBackendSuccessEnvelope } from '@/lib/bff/envelope';
import {
  projectLobbyDisplayResponse,
  type ProjectedLobbyDisplay,
} from '@/lib/bff/public-projections';
import { getServerEnv } from '@/lib/env';

/**
 * Fetches the initial projected Lobby Display snapshot server-side for
 * `/<tenantSlug>/display` so the board renders immediately on first paint
 * before the browser-native SSE stream opens. Failures return `null` cleanly
 * so the SSE stream still takes over.
 */
export async function fetchInitialLobbyDisplay(
  tenantSlug: string
): Promise<ProjectedLobbyDisplay | null> {
  const parsedTenantCode = tenantCodeSchema.safeParse(tenantSlug);
  if (!parsedTenantCode.success) {
    return null;
  }

  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return null;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/queue/display`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': parsedTenantCode.data,
      },
    });
  } catch {
    return null;
  }

  if (!upstream.ok) {
    return null;
  }

  let payload: unknown;
  try {
    payload = await upstream.json();
  } catch {
    return null;
  }

  const envelope = parseBackendSuccessEnvelope(payload);
  return projectLobbyDisplayResponse(envelope ? envelope.data : payload);
}
