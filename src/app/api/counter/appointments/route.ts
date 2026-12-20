import { handleCounterAppointmentsRequest } from '@/lib/bff/counter-intake-routes';

export async function GET(request: Request) {
  return handleCounterAppointmentsRequest(request);
}
