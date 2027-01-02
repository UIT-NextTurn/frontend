import {
  handleCounterAppointmentProviderReassignRequest,
  type CounterRouteContext,
} from '@/lib/bff/counter-intake-routes';

export async function PATCH(request: Request, context: CounterRouteContext) {
  return handleCounterAppointmentProviderReassignRequest(request, context);
}
