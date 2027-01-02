import {
  handleTicketImmediateIntakeRequest,
  type CounterTicketRouteContext,
} from '@/lib/bff/counter-queue-routes';

export async function POST(request: Request, context: CounterTicketRouteContext) {
  return handleTicketImmediateIntakeRequest(request, context);
}
