import {
  handleCounterReceptionPointQrRequest,
  type CounterRouteContext,
} from '@/lib/bff/counter-intake-routes';

export async function GET(request: Request, context: CounterRouteContext) {
  return handleCounterReceptionPointQrRequest(request, context);
}
