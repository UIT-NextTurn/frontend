import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import {
  clearLookupAttestation,
  isLookupAttestationForTenant,
  LOOKUP_ATTESTATION_COOKIE_NAME,
} from '@/features/appointments/lookup-attestation';
import { customerLogoutRequestSchema } from '@/features/customer-auth/customer-otp.schema';
import {
  BOOKING_CONTACT_COOKIE_NAME,
  clearBookingContactAssertion,
  isBookingContactAssertionForTenant,
} from '@/lib/auth/booking-contact-assertion';
import {
  clearAllCustomerSessionCookies,
  clearCustomerTenantSession,
  CUSTOMER_COOKIE_NAMES,
  getAllServerCustomerTokens,
  getServerCustomerCookieTenantCodes,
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

  if (tenantCode && !clearAll) {
    const tenantTokens = await getServerCustomerTokens(tenantCode);
    await revokeBackendCustomerSessionBestEffort(
      tenantTokens.accessToken,
      tenantTokens.refreshToken
    );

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

    clearBookingContactAssertion(response, tenantCode);
    clearLookupAttestation(response, tenantCode);

    try {
      const secretConfig = getCustomerSessionSecretConfig();
      const store = await getServerCustomerSessionStore(secretConfig);
      const { remainingTenantCount } = await clearCustomerTenantSession(
        response,
        store,
        tenantCode,
        {
          secretConfig,
        }
      );

      if (remainingTenantCount === 0) {
        const legacyTokens = await getServerCustomerTokens();
        if (legacyTokens.accessToken || legacyTokens.refreshToken) {
          await revokeBackendCustomerSessionBestEffort(
            legacyTokens.accessToken,
            legacyTokens.refreshToken
          );
        }
        clearBookingContactAssertion(response);
        clearLookupAttestation(response);
      } else {
        const cookieStore = await cookies();
        const legacyBookingContact = cookieStore.get(BOOKING_CONTACT_COOKIE_NAME)?.value;
        if (
          await isBookingContactAssertionForTenant(legacyBookingContact, tenantCode, secretConfig)
        ) {
          clearBookingContactAssertion(response);
        }
        const legacyLookupAttestation = cookieStore.get(LOOKUP_ATTESTATION_COOKIE_NAME)?.value;
        if (await isLookupAttestationForTenant(legacyLookupAttestation, tenantCode, secretConfig)) {
          clearLookupAttestation(response);
        }
      }
    } catch {
      const legacyTokens = await getServerCustomerTokens();
      if (legacyTokens.accessToken || legacyTokens.refreshToken) {
        await revokeBackendCustomerSessionBestEffort(
          legacyTokens.accessToken,
          legacyTokens.refreshToken
        );
      }
      clearAllCustomerSessionCookies(response, { tenantCodes: [tenantCode] });
      clearBookingContactAssertion(response);
      clearLookupAttestation(response);
    }

    return response;
  }

  const knownTenantCodeSet = new Set<string>();
  try {
    const secretConfig = getCustomerSessionSecretConfig();
    const store = await getServerCustomerSessionStore(secretConfig);
    for (const code of Object.keys(store.sessionsByTenant)) {
      knownTenantCodeSet.add(code);
    }
  } catch {
    // Fall back to cookie-name discovery and legacy global cleanup when session metadata cannot be decoded.
  }

  const discoveredTenantCodes = await getServerCustomerCookieTenantCodes([
    CUSTOMER_COOKIE_NAMES.accessToken,
    CUSTOMER_COOKIE_NAMES.refreshToken,
    BOOKING_CONTACT_COOKIE_NAME,
    LOOKUP_ATTESTATION_COOKIE_NAME,
  ]);
  for (const code of discoveredTenantCodes) {
    knownTenantCodeSet.add(code);
  }

  const knownTenantCodes = Array.from(knownTenantCodeSet);
  const allTokens = await getAllServerCustomerTokens(knownTenantCodes);
  await Promise.all(
    allTokens.map(({ accessToken, refreshToken }) =>
      revokeBackendCustomerSessionBestEffort(accessToken, refreshToken)
    )
  );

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
  clearAllCustomerSessionCookies(response, { tenantCodes: knownTenantCodes });
  clearBookingContactAssertion(response);
  clearLookupAttestation(response);
  for (const code of knownTenantCodes) {
    clearBookingContactAssertion(response, code);
    clearLookupAttestation(response, code);
  }
  return response;
}
