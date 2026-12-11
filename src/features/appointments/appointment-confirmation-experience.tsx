'use client';

import { AlertTriangle, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { EmailOtpSheetProps } from '@/features/customer-auth/email-otp-sheet';

import {
  AppointmentApiError,
  fetchAppointmentConfirmation,
  resolveAppointmentErrorMessage,
} from './appointment-api';
import {
  AppointmentConfirmationCard,
  type AppointmentActionContext,
} from './appointment-confirmation-card';
import { AppointmentQrReveal } from './appointment-qr-reveal';
import type { AppointmentConfirmationData, AppointmentPresentation } from './appointment.schema';
import { AppointmentVerificationPanel } from './appointment-verification-panel';

type ConfirmationView =
  | { kind: 'loading' }
  | { kind: 'ready'; data: AppointmentConfirmationData }
  | { kind: 'verify' }
  | { kind: 'notFound' }
  | { kind: 'failed'; message: string };

export interface AppointmentConfirmationExperienceProps {
  tenantSlug: string;
  appointmentCode: string;
  tenantName: string;
  presentation?: AppointmentPresentation;
  showCreatedBanner?: boolean;
  actions?: ReactNode;
  renderActions?: (context: AppointmentActionContext) => ReactNode;
  onSendOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

/**
 * Customer-facing Appointment confirmation surface. It renders the safe card,
 * the memory-only QR reveal, and a verification gate for direct links, while
 * leaving cancel and reschedule controls to the `actions` / `renderActions`
 * slots so `TRK-04` Widget and `TRK-03` ticket 07 can mount them unchanged.
 */
export function AppointmentConfirmationExperience({
  tenantSlug,
  appointmentCode,
  tenantName,
  presentation = 'web',
  showCreatedBanner = false,
  actions,
  renderActions,
  onSendOtp,
  onVerifyOtp,
}: AppointmentConfirmationExperienceProps) {
  const [view, setView] = useState<ConfirmationView>({ kind: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const isWidget = presentation === 'widget';

  useEffect(() => {
    let isActive = true;

    fetchAppointmentConfirmation({ tenantSlug, appointmentCode })
      .then((data) => {
        if (isActive) {
          setView({ kind: 'ready', data });
        }
      })
      .catch((error: unknown) => {
        if (!isActive) {
          return;
        }
        if (error instanceof AppointmentApiError) {
          if (error.status === 401 && error.requiresVerification) {
            setView({ kind: 'verify' });
            return;
          }
          if (error.status === 404) {
            setView({ kind: 'notFound' });
            return;
          }
          setView({ kind: 'failed', message: error.message });
          return;
        }
        setView({ kind: 'failed', message: resolveAppointmentErrorMessage(error) });
      });

    return () => {
      isActive = false;
    };
  }, [tenantSlug, appointmentCode, reloadKey]);

  if (view.kind === 'loading') {
    return (
      <Shell presentation={presentation}>
        <p
          role="status"
          aria-live="polite"
          className="rounded-nt-pane border border-nt-rule bg-nt-customer-card px-4 py-4 text-sm text-nt-ink-muted"
        >
          Đang tải thông tin lịch hẹn...
        </p>
      </Shell>
    );
  }

  if (view.kind === 'notFound') {
    return (
      <Shell presentation={presentation}>
        <section className="rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-5 text-nt-ink">
          <h1 className="text-[22px] font-bold leading-[1.28]">Không tìm thấy lịch hẹn</h1>
          <p className="mt-2 text-sm text-nt-ink-muted">
            Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.
          </p>
          {isWidget ? null : (
            <Link
              href={`/${encodeURIComponent(tenantSlug)}/appointments/lookup`}
              className="mt-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-nt-tenant-brand underline-offset-4 hover:underline"
            >
              Tra cứu lịch hẹn khác
            </Link>
          )}
        </section>
      </Shell>
    );
  }

  if (view.kind === 'failed') {
    return (
      <Shell presentation={presentation}>
        <Alert variant="destructive" className="space-y-3">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Không thể tải thông tin lịch hẹn</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{view.message}</p>
            <Button
              type="button"
              variant="secondary"
              size="default"
              onClick={() => {
                setView({ kind: 'loading' });
                setReloadKey((previous) => previous + 1);
              }}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      </Shell>
    );
  }

  if (view.kind === 'verify') {
    return (
      <Shell presentation={presentation}>
        <AppointmentConfirmationCard
          tenantSlug={tenantSlug}
          appointmentCode={appointmentCode}
          tenantName={tenantName}
          appointment={null}
          presentation={presentation}
          verificationSlot={
            <AppointmentVerificationPanel
              tenantSlug={tenantSlug}
              appointmentCode={appointmentCode}
              presentation={presentation}
              onSendOtp={onSendOtp}
              onVerifyOtp={onVerifyOtp}
              onResolved={(data) => {
                setView({ kind: 'ready', data });
              }}
            />
          }
        />
      </Shell>
    );
  }

  const { appointment } = view.data;

  return (
    <Shell presentation={presentation}>
      <AppointmentConfirmationCard
        tenantSlug={tenantSlug}
        appointmentCode={appointment.appointmentCode}
        tenantName={tenantName}
        appointment={appointment}
        presentation={presentation}
        successBanner={showCreatedBanner && !bannerDismissed}
        onDismissSuccessBanner={() => {
          setBannerDismissed(true);
        }}
        qrReveal={
          <AppointmentQrReveal
            tenantSlug={tenantSlug}
            appointmentCode={appointment.appointmentCode}
            hasCustomerEmail={appointment.hasCustomerEmail}
            immediateReveal={view.data.qrReveal.immediate}
            presentation={presentation}
            onSendOtp={onSendOtp}
            onVerifyOtp={onVerifyOtp}
          />
        }
        actions={actions}
        renderActions={renderActions}
      />
      {isWidget ? null : (
        <Link
          href={`/${encodeURIComponent(tenantSlug)}/appointments/lookup`}
          className="mt-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-nt-tenant-brand underline-offset-4 hover:underline"
        >
          Tra cứu lịch hẹn khác
        </Link>
      )}
    </Shell>
  );
}

interface ShellProps {
  presentation: AppointmentPresentation;
  children: ReactNode;
}

function Shell({ presentation, children }: ShellProps) {
  const isWidget = presentation === 'widget';
  return (
    <main
      data-presentation={presentation}
      className={
        isWidget
          ? 'bg-nt-customer-canvas px-3 py-4'
          : 'min-h-screen bg-nt-customer-canvas px-4 py-8 sm:px-6'
      }
    >
      <div className="mx-auto w-full max-w-[640px]">{children}</div>
    </main>
  );
}
