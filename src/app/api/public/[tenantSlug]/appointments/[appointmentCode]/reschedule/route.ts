import {
  buildUpstreamRescheduleBody,
  executeAppointmentMutation,
} from '@/features/appointments/appointment-mutation-service';
import { appointmentRescheduleRequestSchema } from '@/features/appointments/appointment.schema';

export interface AppointmentRescheduleRouteContext {
  params: Promise<{ tenantSlug: string; appointmentCode: string }>;
}

/**
 * Appointment Reschedule BFF handler (`PUT /api/v1/public/appointments/{id}/reschedule`).
 * Resolves `appointmentId` server-side, enforces CSRF, mutation rate limits,
 * and delegated booking-contact OTP ownership, and distinguishes preservation,
 * explicit Service Point replacement, and explicit pooled clearing (`Để cơ sở sắp xếp`).
 */
export async function PUT(request: Request, { params }: AppointmentRescheduleRouteContext) {
  return executeAppointmentMutation({
    request,
    params,
    bodySchema: appointmentRescheduleRequestSchema,
    allowEmptyBody: false,
    invalidBodyField: 'newSlotId',
    buildUpstreamRequest: (appointmentId, customerPhone, parsedBody) => ({
      pathSuffix: `/api/v1/public/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
      method: 'PUT',
      body: buildUpstreamRescheduleBody(customerPhone, parsedBody),
    }),
  });
}
