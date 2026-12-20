import { handleCounterReceptionPointsRequest } from '@/lib/bff/counter-intake-routes';

export async function GET(request: Request) {
  return handleCounterReceptionPointsRequest(request);
}
