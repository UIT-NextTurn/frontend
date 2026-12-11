import {
  executeAppointmentMutation,
  resolveEffectiveCancelReason,
} from '@/features/appointments/appointment-mutation-service';
import { appointmentCancelRequestSchema } from '@/features/appointments/appointment.schema';

export interface AppointmentCancelRouteContext {
  params: Promise<{ tenantSlug: string; appointmentCode: string }>;
}

/**
 * Appointment Cancel BFF handler (`POST /api/v1/public/appointments/{id}/cancel`).
 * Resolves `appointmentId` server-side, enforces CSRF, mutation rate limits,
 * and delegated booking-contact OTP ownership, and injects the required fallback
 * reason when blank without exposing that backend rule to the browser.
 */
export async function POST(request: Request, { params }: AppointmentCancelRouteContext) {
  return executeAppointmentMutation({
    request,
    params,
    bodySchema: appointmentCancelRequestSchema,
    allowEmptyBody: true,
    invalidBodyField: 'cancellationReason',
    buildUpstreamRequest: (appointmentId, customerPhone, parsedBody) => ({
      pathSuffix: `/api/v1/public/appointments/${encodeURIComponent(appointmentId)}/cancel`,
      method: 'POST',
      body: {
        customerPhone,
        cancellationReason: resolveEffectiveCancelReason(
          parsedBody.cancellationReason ?? parsedBody.reason
        ),
      },
    }),
  });
}
