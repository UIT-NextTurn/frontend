'use client';

import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useEffect, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormPaneSkeleton } from '@/components/ui/skeleton';
import { CustomerMainSurface } from '@/features/customer/customer-web-shell-context';
import type { EmailOtpSheetProps } from '@/features/customer-auth/email-otp-sheet';
import { syncVerifiedAppointmentToLedger } from '@/lib/ledger/customer-ledger';

import {
  AppointmentApiError,
  fetchAppointmentConfirmation,
  resolveAppointmentErrorMessage,
} from './appointment-api';
import {
  AppointmentConfirmationCard,
  type AppointmentActionContext,
} from './appointment-confirmation-card';
import { AppointmentManagementActions } from './appointment-management-actions';
import { AppointmentQrReveal } from './appointment-qr-reveal';
import type { AppointmentConfirmationData, AppointmentPresentation } from './appointment.schema';
import { AppointmentVerificationPanel } from './appointment-verification-panel';

type ConfirmationView =
  | { kind: 'loading' }
  | { kind: 'ready'; data: AppointmentConfirmationData }
  | { kind: 'verify' }
  | { kind: 'notFound' }
  | { kind: 'failed'; message: string };

const BOOKING_BANNER_STORAGE_PREFIX = 'nt.booking.banner.';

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
  onSendDelegatedOtp?: EmailOtpSheetProps['onSendOtp'];
  onVerifyDelegatedOtp?: EmailOtpSheetProps['onVerifyOtp'];
}

/**
 * Customer-facing Appointment confirmation surface. It renders the safe card,
 * the memory-only QR reveal, a verification gate for direct links, and
 * Widget-ready Cancel and Reschedule controls when `canModify === true`, while
 * still honoring custom `actions` / `renderActions` overrides.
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
  onSendDelegatedOtp,
  onVerifyDelegatedOtp,
}: AppointmentConfirmationExperienceProps) {
  const [view, setView] = useState<ConfirmationView>({ kind: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [hasOneTimeBanner, setHasOneTimeBanner] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [mutationNotice, setMutationNotice] = useState<'cancelled' | 'rescheduled' | null>(null);
  const isWidget = presentation === 'widget';

  useEffect(() => {
    let isActive = true;

    fetchAppointmentConfirmation({ tenantSlug, appointmentCode })
      .then((data) => {
        if (!isActive) {
          return;
        }
        if (typeof window !== 'undefined') {
          const storageKey = `${BOOKING_BANNER_STORAGE_PREFIX}${appointmentCode}`;
          try {
            if (window.sessionStorage.getItem(storageKey) !== null) {
              window.sessionStorage.removeItem(storageKey);
              setHasOneTimeBanner(true);
            }
          } catch {
            // Ignore storage failures in restricted iframe contexts.
          }
        }
        setView({ kind: 'ready', data });
        void syncVerifiedAppointmentToLedger(tenantSlug, data.appointment);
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
        <FormPaneSkeleton
          fields={3}
          showActions={false}
          surface="customer"
          label="Đang tải thông tin lịch hẹn..."
          className="rounded-nt-ticket"
        />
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
              className="mt-4 inline-flex min-h-[44px] items-center text-sm font-semibold text-nt-tenant-brand-ink underline-offset-4 hover:underline"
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
          <AlertTitle as="h1">Không thể tải thông tin lịch hẹn</AlertTitle>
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
                void syncVerifiedAppointmentToLedger(tenantSlug, data.appointment);
              }}
            />
          }
        />
      </Shell>
    );
  }

  const { appointment } = view.data;
  const resolvedRenderActions =
    renderActions ??
    (actions === undefined
      ? () => (
          <AppointmentManagementActions
            tenantSlug={tenantSlug}
            appointment={appointment}
            presentation={presentation}
            onSendDelegatedOtp={onSendDelegatedOtp}
            onVerifyDelegatedOtp={onVerifyDelegatedOtp}
            onAppointmentUpdated={(updated, action) => {
              setView({ kind: 'ready', data: { ...view.data, appointment: updated } });
              setMutationNotice(action === 'cancel' ? 'cancelled' : 'rescheduled');
              void syncVerifiedAppointmentToLedger(tenantSlug, updated);
            }}
          />
        )
      : undefined);

  return (
    <Shell presentation={presentation}>
      {mutationNotice ? (
        <Alert variant="success" role="status" className="mb-4">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <AlertDescription>
            {mutationNotice === 'cancelled'
              ? 'Đã hủy lịch hẹn thành công.'
              : 'Đổi lịch hẹn thành công.'}
          </AlertDescription>
        </Alert>
      ) : null}

      <AppointmentConfirmationCard
        tenantSlug={tenantSlug}
        appointmentCode={appointment.appointmentCode}
        tenantName={tenantName}
        appointment={appointment}
        presentation={presentation}
        successBanner={(showCreatedBanner || hasOneTimeBanner) && !bannerDismissed}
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
        renderActions={resolvedRenderActions}
      />
      {isWidget ? null : (
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link
            href={`/${encodeURIComponent(tenantSlug)}/appointments/lookup`}
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-nt-tenant-brand-ink underline-offset-4 hover:underline"
          >
            Tra cứu lịch hẹn khác
          </Link>
          <Link
            href={`/${encodeURIComponent(tenantSlug)}/account`}
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-nt-tenant-brand-ink underline-offset-4 hover:underline"
          >
            Xem tài khoản
          </Link>
          <Link
            href={`/${encodeURIComponent(tenantSlug)}`}
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-nt-ink-muted underline-offset-4 hover:text-nt-ink hover:underline"
          >
            Về trang dịch vụ
          </Link>
        </div>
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
    <CustomerMainSurface
      data-presentation={presentation}
      className={
        isWidget
          ? 'bg-nt-customer-canvas px-3 py-4'
          : 'min-h-screen bg-nt-customer-canvas px-4 py-8 sm:px-6'
      }
    >
      <div className="mx-auto w-full max-w-[640px]">{children}</div>
    </CustomerMainSurface>
  );
}
