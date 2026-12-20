import { handleCounterIntakeWalkInRequest } from '@/lib/bff/counter-intake-routes';

export async function POST(request: Request) {
  return handleCounterIntakeWalkInRequest(request);
}
