import { NextResponse } from 'next/server';

import {
  applyCustomerTenantSessionUpsert,
  getServerCustomerSessionStore,
  prepareCustomerTenantSessionUpsert,
  toPublicCustomerSession,
} from '@/lib/auth/customer-session';
import { handleCustomerOtpVerify } from '@/lib/bff/customer-otp-routes';
import { buildBffErrorResponse } from '@/lib/bff/envelope';
import { CUSTOMER_RATE_LIMIT_POLICIES } from '@/lib/bff/rate-limit';
import { fetchWidgetTenantPublicConfig } from '@/lib/widget/widget-config';
import { isWidgetOriginAllowed, normalizeWidgetOrigin } from '@/lib/widget/widget-origin';
import { setWidgetSessionCookie, signWidgetSessionToken } from '@/lib/widget/widget-session';

/**
 * Verifies a 6-digit Customer Email OTP via the Java backend, fails closed on
 * `mock-keycloak-*` tokens or missing `userId`, and establishes a Tenant-partitioned
 * Customer session isolated from Tenant Staff OIDC cookies.
 */
export async function POST(request: Request) {
  return handleCustomerOtpVerify<string | null>(request, {
    validateWidgetOrigin: async ({ request: req, tenantCode }) => {
      const rawWidgetOrigin = req.headers.get('x-nextturn-widget-origin')?.trim() ?? '';
      if (!rawWidgetOrigin) {
        return { ok: true, state: null };
      }

      const widgetConfig = await fetchWidgetTenantPublicConfig(tenantCode);
      const allowedOrigins = widgetConfig.ok ? widgetConfig.config.allowedOrigins : [];
      const normalizedWidgetOrigin =
        normalizeWidgetOrigin(rawWidgetOrigin) ??
        (widgetConfig.ok && isWidgetOriginAllowed(rawWidgetOrigin, allowedOrigins)
          ? normalizeWidgetOrigin(rawWidgetOrigin, { allowLocalhostHttp: true })
          : null);
      if (
        !widgetConfig.ok ||
        !widgetConfig.config.configured ||
        !normalizedWidgetOrigin ||
        !isWidgetOriginAllowed(normalizedWidgetOrigin, allowedOrigins)
      ) {
        return {
          ok: false,
          response: buildBffErrorResponse(
            403,
            'WIDGET_ORIGIN_UNTRUSTED',
            'Tên miền trang chủ chưa được cấp quyền nhúng tiện ích.'
          ),
        };
      }

      return { ok: true, state: normalizedWidgetOrigin };
    },
    buildRateLimitRules: ({ request: req, tenantCode, email, otp }) =>
      CUSTOMER_RATE_LIMIT_POLICIES.otpVerify(req, email, `${tenantCode}:${email}:${otp}`),
    failClosedLogPrefix: '[customer-otp-verify]',
    buildSuccessResponse: async ({
      tenantCode,
      email,
      userId,
      accessToken,
      refreshToken,
      secretConfig,
      widgetState: verifiedWidgetOrigin,
    }) => {
      const existingStore = await getServerCustomerSessionStore(secretConfig);
      const previousTenantSession = Object.prototype.hasOwnProperty.call(
        existingStore.sessionsByTenant,
        tenantCode
      )
        ? existingStore.sessionsByTenant[tenantCode]
        : undefined;
      const preservedPhone =
        previousTenantSession &&
        previousTenantSession.userId === userId &&
        previousTenantSession.verifiedEmail === email
          ? previousTenantSession.claimedPhone
          : undefined;

      const preparedUpsert = await prepareCustomerTenantSessionUpsert({
        existingStore,
        tenantCode,
        userId,
        verifiedEmail: email,
        claimedPhone: preservedPhone,
        accessToken,
        refreshToken,
        secretConfig,
      });

      const widgetToken = verifiedWidgetOrigin
        ? (
            await signWidgetSessionToken(
              {
                tenantCode,
                userId,
                externalMemberId: `otp:${userId}`,
                fullName: email,
                email,
                phoneNumber: preservedPhone ?? '',
                originDomain: verifiedWidgetOrigin,
              },
              secretConfig
            )
          ).token
        : null;

      const response = NextResponse.json(
        {
          success: true,
          data: {
            status: 'authenticated',
            session: toPublicCustomerSession(preparedUpsert.session),
            ...(widgetToken ? { ephemeralToken: widgetToken } : {}),
          },
        },
        {
          status: 200,
          headers: { 'Cache-Control': 'no-store' },
        }
      );

      applyCustomerTenantSessionUpsert(response, preparedUpsert);
      if (widgetToken) {
        setWidgetSessionCookie(response, widgetToken);
      }

      return response;
    },
  });
}
