'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { CustomerPageHeader } from '@/features/customer/customer-page-header';
import {
  CustomerMainSurface,
  useCustomerWebShell,
} from '@/features/customer/customer-web-shell-context';
import { syncVerifiedAppointmentToLedger } from '@/lib/ledger/customer-ledger';

import { AppointmentLookupForm } from './appointment-lookup-form';
import type { AppointmentPresentation } from './appointment.schema';

export interface AppointmentLookupExperienceProps {
  tenantSlug: string;
  presentation?: AppointmentPresentation;
  initialCode?: string;
}

/**
 * Standalone Appointment recovery screen. A successful lookup navigates to the
 * confirmation route, where the freshly minted attestation lets the QR reveal
 * skip a second verification.
 */
export function AppointmentLookupExperience({
  tenantSlug,
  presentation = 'web',
  initialCode,
}: AppointmentLookupExperienceProps) {
  const router = useRouter();
  const isWidget = presentation === 'widget';
  const { isInsideShell } = useCustomerWebShell();

  return (
    <CustomerMainSurface
      data-presentation={presentation}
      className={
        isWidget
          ? 'bg-nt-customer-canvas px-3 py-4'
          : 'min-h-screen bg-nt-customer-canvas px-4 py-8 sm:px-6'
      }
    >
      <div className="mx-auto w-full max-w-[640px] space-y-5">
        <CustomerPageHeader
          title="Tra cứu lịch hẹn"
          description="Nhập mã lịch hẹn và số điện thoại đã dùng khi đặt để xem lại lịch hẹn."
        />

        <section className="rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-5">
          <AppointmentLookupForm
            tenantSlug={tenantSlug}
            presentation={presentation}
            {...(initialCode ? { initialCode } : {})}
            onResolved={(data) => {
              void syncVerifiedAppointmentToLedger(tenantSlug, data.appointment);
              router.push(
                `/${encodeURIComponent(tenantSlug)}/appointments/${encodeURIComponent(
                  data.appointment.appointmentCode
                )}`
              );
            }}
          />
        </section>

        {isWidget || isInsideShell ? null : (
          <Link
            href={`/${encodeURIComponent(tenantSlug)}/book`}
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-nt-tenant-brand-ink underline-offset-4 hover:underline"
          >
            Quay lại đặt lịch hẹn
          </Link>
        )}
      </div>
    </CustomerMainSurface>
  );
}
