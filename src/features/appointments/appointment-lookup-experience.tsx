'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { CustomerMainSurface } from '@/features/customer/customer-web-shell-context';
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
        <header className="space-y-1">
          <h1 className="text-[22px] font-bold leading-[1.28] text-nt-ink">Tra cứu lịch hẹn</h1>
          <p className="text-sm text-nt-ink-muted">
            Nhập mã lịch hẹn và số điện thoại đã dùng khi đặt để xem lại lịch hẹn.
          </p>
        </header>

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

        {isWidget ? null : (
          <Link
            href={`/${encodeURIComponent(tenantSlug)}`}
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-nt-tenant-brand-ink underline-offset-4 hover:underline"
          >
            Quay lại đặt lịch hẹn
          </Link>
        )}
      </div>
    </CustomerMainSurface>
  );
}
