import { handleCounterIntakeAppointmentRequest } from '@/lib/bff/counter-intake-routes';

export async function POST(request: Request) {
  return handleCounterIntakeAppointmentRequest(request);
}
