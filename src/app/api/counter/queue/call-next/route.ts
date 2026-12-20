import { handleCallNextRequest } from '@/lib/bff/counter-queue-routes';

export async function POST(request: Request) {
  return handleCallNextRequest(request);
}
