import { CalendarDays, CheckCircle2, Clock, Mail, MapPin, Phone, X } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

import {
  appointmentStatusLabels,
  formatAppointmentDate,
  formatSlotRange,
  type AppointmentPresentation,
  type AppointmentPublic,
  type AppointmentStatus,
} from './appointment.schema';

export interface AppointmentActionContext {
  tenantSlug: string;
  appointmentCode: string;
  status: AppointmentStatus;
  canModify: boolean;
  serviceId: string;
  requestedProviderId?: string;
  workDate: string;
  slotStart: string;
  slotEnd: string;
}

export interface AppointmentConfirmationCardProps {
  tenantSlug: string;
  appointmentCode: string;
  tenantName: string;
  appointment?: AppointmentPublic | null;
  presentation?: AppointmentPresentation;
  successBanner?: boolean;
  onDismissSuccessBanner?: () => void;
  qrReveal?: ReactNode;
  verificationSlot?: ReactNode;
  actions?: ReactNode;
  renderActions?: (context: AppointmentActionContext) => ReactNode;
}

interface DetailRowProps {
  label: string;
  children: ReactNode;
}

function DetailRow({ label, children }: DetailRowProps) {
  return (
    <div className="flex flex-col gap-0.5 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <dt className="text-sm text-nt-ink-muted">{label}</dt>
      <dd className="text-sm font-semibold text-nt-ink sm:text-right">{children}</dd>
    </div>
  );
}

function buildActionContext(
  tenantSlug: string,
  appointment: AppointmentPublic
): AppointmentActionContext {
  return {
    tenantSlug,
    appointmentCode: appointment.appointmentCode,
    status: appointment.status,
    canModify: appointment.canModify,
    serviceId: appointment.serviceId,
    ...(appointment.requestedProviderId
      ? { requestedProviderId: appointment.requestedProviderId }
      : {}),
    workDate: appointment.workDate,
    slotStart: appointment.slotStart,
    slotEnd: appointment.slotEnd,
  };
}

/**
 * Widget-ready Appointment confirmation card. It renders only Customer-safe
 * fields, mounts the QR reveal in its own slot, and exposes `actions` /
 * `renderActions` so cancel and reschedule controls can appear when
 * `canModify === true` without coupling this card to those workflows.
 */
export function AppointmentConfirmationCard({
  tenantSlug,
  appointmentCode,
  tenantName,
  appointment = null,
  presentation = 'web',
  successBanner = false,
  onDismissSuccessBanner,
  qrReveal,
  verificationSlot,
  actions,
  renderActions,
}: AppointmentConfirmationCardProps) {
  const isWidget = presentation === 'widget';
  const renderedActions =
    appointment && appointment.canModify
      ? renderActions
        ? renderActions(buildActionContext(tenantSlug, appointment))
        : actions
      : null;

  return (
    <section
      data-presentation={presentation}
      aria-label="Thông tin lịch hẹn"
      className={cn(
        'w-full rounded-nt-ticket border border-nt-rule bg-nt-customer-card text-nt-ink',
        isWidget ? 'p-4' : 'p-5 sm:p-6'
      )}
    >
      <header className="space-y-1">
        <p className="text-sm font-semibold text-nt-tenant-brand-ink">{tenantName}</p>
        <h1 className="text-[22px] font-bold leading-[1.28] text-nt-ink">
          {appointment ? 'Lịch hẹn của bạn' : 'Xác minh lịch hẹn'}
        </h1>
        <p className="font-mono text-sm font-semibold tracking-wide text-nt-ink-muted">
          {appointmentCode}
        </p>
      </header>

      {successBanner ? (
        <div
          role="status"
          className="mt-4 flex items-start gap-3 rounded-nt-control border border-nt-moss-border bg-nt-moss-wash px-3 py-3 text-nt-moss-ink"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-bold">Đặt lịch thành công</p>
            <p className="text-sm">
              {appointment?.hasCustomerEmail === false
                ? 'Hãy lưu mã lịch hẹn để tra cứu lại khi cần.'
                : 'Thông tin xác nhận đã được gửi tới email đã đặt lịch.'}
            </p>
          </div>
          {onDismissSuccessBanner ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Đóng thông báo đặt lịch thành công"
              onClick={onDismissSuccessBanner}
              className="h-11 w-11 shrink-0 text-nt-moss-ink"
            >
              <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      ) : null}

      {appointment ? (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-nt-instrument border border-nt-rule bg-nt-well px-2 py-1 text-xs font-semibold text-nt-ink">
              <CalendarDays className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
              {appointmentStatusLabels[appointment.status]}
            </span>
          </div>

          <dl className="mt-2 divide-y divide-nt-rule">
            <DetailRow label="Mã lịch hẹn">{appointment.appointmentCode}</DetailRow>
            <DetailRow label="Dịch vụ">{appointment.serviceName}</DetailRow>
            <DetailRow label="Thời gian">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                {formatAppointmentDate(appointment.workDate)},{' '}
                {formatSlotRange(appointment.slotStart, appointment.slotEnd)}
              </span>
            </DetailRow>
            <DetailRow label="Cơ sở">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                {appointment.tenantName}
              </span>
            </DetailRow>
            {appointment.requestedProviderId && appointment.requestedProviderName ? (
              <DetailRow label="Điểm phục vụ">{appointment.requestedProviderName}</DetailRow>
            ) : null}
            <DetailRow label="Thời gian tiếp đón">
              Từ {appointment.checkInWindow.opensAt} đến {appointment.checkInWindow.closesAt}
            </DetailRow>
            {appointment.customerName ? (
              <DetailRow label="Khách hàng">{appointment.customerName}</DetailRow>
            ) : null}
            <DetailRow label="Liên hệ">
              <span className="inline-flex items-center gap-1.5">
                <Phone className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                {appointment.customerPhoneMasked}
              </span>
            </DetailRow>
          </dl>

          <p className="mt-3 flex items-start gap-2 rounded-nt-control border border-nt-rule bg-nt-well px-3 py-2 text-xs text-nt-ink-muted">
            <Mail className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            {appointment.hasCustomerEmail
              ? 'Thông tin xác nhận đã được gửi tới email đã đặt lịch.'
              : 'Lịch hẹn này không có email xác nhận. Vui lòng lưu mã lịch hẹn để tra cứu.'}
          </p>

          {qrReveal ? <div className="mt-4">{qrReveal}</div> : null}

          {renderedActions ? <div className="mt-4 space-y-2">{renderedActions}</div> : null}
        </>
      ) : (
        <div className="mt-4 space-y-3">
          <p className="rounded-nt-control border border-dashed border-nt-rule-strong bg-nt-well px-3 py-4 text-sm text-nt-ink-muted">
            Xác minh để xem chi tiết lịch hẹn.
          </p>
          {verificationSlot}
        </div>
      )}
    </section>
  );
}
