import {
  handleCounterAppointmentCancelRequest,
  type CounterRouteContext,
} from '@/lib/bff/counter-intake-routes';

export async function POST(request: Request, context: CounterRouteContext) {
  return handleCounterAppointmentCancelRequest(request, context);
}
