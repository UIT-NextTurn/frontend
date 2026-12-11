import { NextResponse } from 'next/server';

import { clearLookupAttestation } from '@/features/appointments/lookup-attestation';
import { customerLogoutRequestSchema } from '@/features/customer-auth/customer-otp.schema';
import { clearBookingContactAssertion } from '@/lib/auth/booking-contact-assertion';
import {
  clearAllCustomerSessionCookies,
  clearCustomerTenantSession,
  getServerCustomerSessionStore,
  getServerCustomerTokens,
  isMockKeycloakToken,
} from '@/lib/auth/customer-session';
import { enforceCsrfProtection } from '@/lib/bff/csrf';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { CUSTOMER_RATE_LIMIT_POLICIES, enforceCustomerRateLimits } from '@/lib/bff/rate-limit';
import { getCustomerSessionSecretConfig, getServerEnv } from '@/lib/env';

async function revokeBackendCustomerSessionBestEffort(
  accessToken: string | null,
  refreshToken: string | null
): Promise<void> {
  const safeAccess = accessToken && !isMockKeycloakToken(accessToken) ? accessToken : null;
  const safeRefresh = refreshToken && !isMockKeycloakToken(refreshToken) ? refreshToken : null;
  if (!safeAccess && !safeRefresh) {
    return;
  }

  try {
    const { backendUrl } = getServerEnv();
    await fetch(`${backendUrl}/api/v1/auth/customer/logout`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(safeAccess ? { Authorization: `Bearer ${safeAccess}` } : {}),
      },
      body: JSON.stringify(safeRefresh ? { refreshToken: safeRefresh } : {}),
    });
  } catch {
    // Clearing local Customer cookies must always succeed even if backend revocation fails.
  }
}

/**
 * Signs out a Customer either from one Tenant (`{ tenantCode }`) or all Tenants
 * (`{ clearAll: true }` or empty body) without touching Tenant Staff OIDC cookies.
 */
export async function POST(request: Request) {
  const csrfFailure = enforceCsrfProtection(request);
  if (csrfFailure) {
    return csrfFailure;
  }

  let parsedBody: unknown = {};
  const rawText = await request.text();
  if (rawText.trim()) {
    try {
      parsedBody = JSON.parse(rawText);
    } catch {
      return buildBffErrorResponse(400, 'SYS_002', 'Dữ liệu yêu cầu không hợp lệ.');
    }
  }

  const parsedInput = customerLogoutRequestSchema.safeParse(parsedBody);
  if (!parsedInput.success) {
    const message = parsedInput.error.issues[0]?.message ?? 'Dữ liệu đăng xuất không hợp lệ.';
    return buildBffErrorResponse(400, 'SYS_002', message);
  }

  const rateLimitFailure = enforceCustomerRateLimits(CUSTOMER_RATE_LIMIT_POLICIES.logout(request));
  if (rateLimitFailure) {
    return rateLimitFailure;
  }

  const { tenantCode, clearAll } = parsedInput.data;
  const { accessToken, refreshToken } = await getServerCustomerTokens();

  if (tenantCode && !clearAll) {
    const response = NextResponse.json(
      {
        success: true,
        data: {
          loggedOut: true,
          scope: 'tenant',
          tenantCode,
        },
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }
    );

    try {
      const secretConfig = getCustomerSessionSecretConfig();
      const store = await getServerCustomerSessionStore(secretConfig);
      const { remainingTenantCount } = clearCustomerTenantSession(response, store, tenantCode, {
        secretConfig,
      });

      if (remainingTenantCount === 0) {
        await revokeBackendCustomerSessionBestEffort(accessToken, refreshToken);
      }
    } catch {
      await revokeBackendCustomerSessionBestEffort(accessToken, refreshToken);
      clearAllCustomerSessionCookies(response);
    }

    return response;
  }

  await revokeBackendCustomerSessionBestEffort(accessToken, refreshToken);

  const response = NextResponse.json(
    {
      success: true,
      data: {
        loggedOut: true,
        scope: 'all',
        tenantCode: null,
      },
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
  clearAllCustomerSessionCookies(response);
  clearBookingContactAssertion(response);
  clearLookupAttestation(response);
  return response;
}
