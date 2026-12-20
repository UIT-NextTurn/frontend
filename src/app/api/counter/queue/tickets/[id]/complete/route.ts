import {
  type CounterTicketRouteContext,
  handleTicketTransitionRequest,
} from '@/lib/bff/counter-queue-routes';

export async function POST(request: Request, context: CounterTicketRouteContext) {
  return handleTicketTransitionRequest(request, context, 'complete');
}
