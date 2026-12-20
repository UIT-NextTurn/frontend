import {
  handleCounterAppointmentRescheduleRequest,
  type CounterRouteContext,
} from '@/lib/bff/counter-intake-routes';

export async function PUT(request: Request, context: CounterRouteContext) {
  return handleCounterAppointmentRescheduleRequest(request, context);
}
