import type { Metadata } from 'next';

import { AppointmentLookupExperience } from '@/features/appointments/appointment-lookup-experience';

export const metadata: Metadata = {
  title: 'Tra cứu lịch hẹn — NextTurn',
  referrer: 'no-referrer',
};

export interface AppointmentLookupPageProps {
  params: Promise<{ tenantSlug: string }>;
}

/**
 * Standalone Appointment recovery route using `Mã lịch hẹn` plus
 * `Số điện thoại`. The form posts the phone in the request body only.
 */
export default async function AppointmentLookupPage({ params }: AppointmentLookupPageProps) {
  const { tenantSlug } = await params;
  return <AppointmentLookupExperience tenantSlug={tenantSlug} />;
}
