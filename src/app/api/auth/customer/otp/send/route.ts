import { handleCustomerOtpSend } from '@/lib/bff/customer-otp-routes';
import { CUSTOMER_RATE_LIMIT_POLICIES } from '@/lib/bff/rate-limit';

/**
 * Dispatches a 6-digit Customer Email OTP via the Java backend after enforcing
 * same-origin CSRF checks, strict email-only input, and multi-dimension rate limits.
 * Deliberately strips `existingUser` from the browser payload.
 */
export async function POST(request: Request) {
  return handleCustomerOtpSend(request, {
    invalidJsonEmailMessage: 'Vui lòng nhập email.',
    buildRateLimitRules: ({ request: req, email }) =>
      CUSTOMER_RATE_LIMIT_POLICIES.otpSend(req, email),
  });
}
