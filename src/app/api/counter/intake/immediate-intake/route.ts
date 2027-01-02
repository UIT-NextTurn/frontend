import { handleCounterAppointmentImmediateIntakeRequest } from '@/lib/bff/counter-intake-routes';

export async function POST(request: Request) {
  return handleCounterAppointmentImmediateIntakeRequest(request);
}
