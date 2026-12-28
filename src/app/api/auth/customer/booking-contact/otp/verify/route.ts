import { NextResponse } from 'next/server';

import {
  prepareBookingContactAssertion,
  setBookingContactAssertionCookie,
  toPublicBookingContactSession,
} from '@/lib/auth/booking-contact-assertion';
import {
  buildCustomerOtpVerifyFailClosedResponse,
  handleCustomerOtpVerify,
  loadEnvAndRejectActiveSessionEmail,
} from '@/lib/bff/customer-otp-routes';
import { CUSTOMER_RATE_LIMIT_POLICIES } from '@/lib/bff/rate-limit';

/**
 * Verifies a 6-digit recipient Email OTP via the Java backend, fails closed on
 * `mock-keycloak-*` tokens or missing `userId`, and mints a 15-minute single-use
 * `nt_booking_contact` cookie while leaving all `nt_customer_*` cookies untouched.
 */
export async function POST(request: Request) {
  return handleCustomerOtpVerify(request, {
    beforeRateLimit: ({ tenantCode, email }) =>
      loadEnvAndRejectActiveSessionEmail(
        tenantCode,
        email,
        buildCustomerOtpVerifyFailClosedResponse
      ),
    buildRateLimitRules: ({ request: req, tenantCode, email, otp }) =>
      CUSTOMER_RATE_LIMIT_POLICIES.bookingContactOtpVerify(
        req,
        email,
        `${tenantCode}:${email}:${otp}`
      ),
    failClosedLogPrefix: '[booking-contact-otp-verify]',
    buildSuccessResponse: async ({ tenantCode, email, userId, secretConfig }) => {
      const preparedAssertion = await prepareBookingContactAssertion({
        tenantCode,
        userId,
        verifiedEmail: email,
        secretConfig,
      });

      const response = NextResponse.json(
        {
          success: true,
          data: {
            status: 'authenticated',
            session: toPublicBookingContactSession(preparedAssertion.assertion),
          },
        },
        {
          status: 200,
          headers: { 'Cache-Control': 'no-store' },
        }
      );

      setBookingContactAssertionCookie(response, preparedAssertion);

      return response;
    },
  });
}
