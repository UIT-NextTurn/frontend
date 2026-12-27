import {
  buildCustomerOtpSendEnvUnavailableResponse,
  handleCustomerOtpSend,
  loadEnvAndRejectActiveSessionEmail,
} from '@/lib/bff/customer-otp-routes';
import { CUSTOMER_RATE_LIMIT_POLICIES } from '@/lib/bff/rate-limit';

/**
 * Dispatches a 6-digit recipient Email OTP for delegated booking (`Đặt cho người khác`)
 * without touching the initiating Customer's session cookies. Rejects recipient emails
 * matching the active Tenant Customer session email.
 */
export async function POST(request: Request) {
  return handleCustomerOtpSend(request, {
    invalidJsonEmailMessage: 'Vui lòng nhập email người nhận.',
    beforeRateLimit: ({ tenantCode, email }) =>
      loadEnvAndRejectActiveSessionEmail(
        tenantCode,
        email,
        buildCustomerOtpSendEnvUnavailableResponse
      ),
    buildRateLimitRules: ({ request: req, email }) =>
      CUSTOMER_RATE_LIMIT_POLICIES.bookingContactOtpSend(req, email),
  });
}
