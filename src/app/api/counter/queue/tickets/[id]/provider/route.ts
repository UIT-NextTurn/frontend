import {
  type CounterTicketRouteContext,
  handleTicketProviderReassignRequest,
} from '@/lib/bff/counter-queue-routes';

export async function PATCH(request: Request, context: CounterTicketRouteContext) {
  return handleTicketProviderReassignRequest(request, context);
}
