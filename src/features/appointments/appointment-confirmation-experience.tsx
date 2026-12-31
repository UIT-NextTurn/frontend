'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TriangleExclamationPoint, CircleCheck, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useMemo, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormPaneSkeleton } from '@/components/ui/skeleton';
import {
  CustomerMainSurface,
  useCustomerWebShell,
} from '@/features/customer/customer-web-shell-context';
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

const appointmentConfirmationQueryKeys = {
  detail: (tenantSlug: string, appointmentCode: string) =>
    ['appointments', 'confirmation', tenantSlug, appointmentCode] as const,
};

interface AppointmentConfirmationResult {
  confirmation: AppointmentConfirmationData;
  hasOneTimeBanner: boolean;
}

function consumeBookingBannerFlag(appointmentCode: string): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const storageKey = `${BOOKING_BANNER_STORAGE_PREFIX}${appointmentCode}`;
  try {
    if (window.sessionStorage.getItem(storageKey) !== null) {
      window.sessionStorage.removeItem(storageKey);
      return true;
    }
  } catch {
    // Ignore storage failures in restricted iframe contexts.
  }
  return false;
}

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
  onBookAnother?: () => void;
  onViewServices?: () => void;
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
  onBookAnother,
  onViewServices,
}: AppointmentConfirmationExperienceProps) {
  const queryClient = useQueryClient();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [mutationNotice, setMutationNotice] = useState<'cancelled' | 'rescheduled' | null>(null);
  const isWidget = presentation === 'widget';
  const { isInsideShell } = useCustomerWebShell();
  const widgetHomeHref = `/${encodeURIComponent(tenantSlug)}/widget`;

  const queryKey = appointmentConfirmationQueryKeys.detail(tenantSlug, appointmentCode);
  const confirmationQuery = useQuery<AppointmentConfirmationResult, Error>({
    queryKey,
    queryFn: async ({ signal }) => {
      const data = await fetchAppointmentConfirmation({ tenantSlug, appointmentCode }, signal);
      const consumedBanner = consumeBookingBannerFlag(appointmentCode);
      void syncVerifiedAppointmentToLedger(tenantSlug, data.appointment);
      return { confirmation: data, hasOneTimeBanner: consumedBanner };
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const view = useMemo<ConfirmationView>(() => {
    if (confirmationQuery.isPending || confirmationQuery.isFetching) {
      return { kind: 'loading' };
    }
    const error = confirmationQuery.error;
    if (
      error instanceof AppointmentApiError &&
      error.status === 401 &&
      error.requiresVerification
    ) {
      return { kind: 'verify' };
    }
    if (confirmationQuery.data && !confirmationQuery.isError && !confirmationQuery.isFetching) {
      return { kind: 'ready', data: confirmationQuery.data.confirmation };
    }
    if (error instanceof AppointmentApiError) {
      if (error.status === 404) {
        return { kind: 'notFound' };
      }
      return { kind: 'failed', message: error.message };
    }
    return { kind: 'failed', message: resolveAppointmentErrorMessage(error) };
  }, [
    confirmationQuery.data,
    confirmationQuery.error,
    confirmationQuery.isError,
    confirmationQuery.isFetching,
    confirmationQuery.isPending,
  ]);

  const hasOneTimeBanner = confirmationQuery.data?.hasOneTimeBanner ?? false;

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
          {isWidget ? (
            onViewServices || onBookAnother ? (
              <Button
                type="button"
                variant="secondary"
                size="default"
                onClick={onViewServices ?? onBookAnother}
                className="mt-4 min-h-[44px]"
              >
                Xem danh sách dịch vụ
              </Button>
            ) : (
              <Button asChild variant="secondary" size="default" className="mt-4 min-h-[44px]">
                <Link href={widgetHomeHref}>Xem danh sách dịch vụ</Link>
              </Button>
            )
          ) : (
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
          <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
          <AlertTitle as="h1">Không thể tải thông tin lịch hẹn</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>{view.message}</p>
            <Button
              type="button"
              variant="secondary"
              size="default"
              onClick={() => {
                void confirmationQuery.refetch();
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
                queryClient.setQueryData<AppointmentConfirmationResult>(queryKey, {
                  confirmation: data,
                  hasOneTimeBanner: false,
                });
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
              queryClient.setQueryData<AppointmentConfirmationResult>(queryKey, (current) => ({
                confirmation: { ...view.data, appointment: updated },
                hasOneTimeBanner: current?.hasOneTimeBanner ?? false,
              }));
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
          <CircleCheck className="h-4 w-4" aria-hidden="true" />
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
      {isWidget ? (
        <div className="mt-5 flex flex-col items-center gap-2">
          {onBookAnother ? (
            <Button
              type="button"
              variant="default"
              size="lg"
              onClick={onBookAnother}
              className="min-h-[48px] w-full bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
            >
              Đặt lịch hẹn khác
            </Button>
          ) : (
            <Button
              asChild
              variant="default"
              size="lg"
              className="min-h-[48px] w-full bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
            >
              <Link href={widgetHomeHref}>Đặt lịch hẹn khác</Link>
            </Button>
          )}

          {onViewServices ? (
            <Button
              type="button"
              variant="ghost"
              size="default"
              onClick={onViewServices}
              className="min-h-[44px] text-sm font-medium text-nt-ink-muted hover:text-nt-ink"
            >
              Xem danh sách dịch vụ
            </Button>
          ) : (
            <Link
              href={widgetHomeHref}
              className="inline-flex min-h-[44px] items-center justify-center rounded-nt-control px-4 text-sm font-medium text-nt-ink-muted underline-offset-4 hover:text-nt-ink hover:underline"
            >
              Xem danh sách dịch vụ
            </Link>
          )}
        </div>
      ) : isInsideShell ? null : (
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
