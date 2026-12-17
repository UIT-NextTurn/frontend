'use client';

import { AlertCircle, CalendarCheck, Footprints, HelpCircle, Ticket, Users } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';

import type { CheckInServiceOption } from '@/features/check-in/check-in.types';
import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';
import { formatVnd } from '@/lib/format/vnd';
import { cn } from '@/lib/utils';

export interface WalkInCheckInTabProps {
  tenantSlug: string;
  receptionQrToken: string;
  scopedService: CheckInServiceOption | null;
  availableServices: CheckInServiceOption[];
  selectedServiceId: string;
  customerPhone: string;
  customerName: string;
  onSelectServiceId: (serviceId: string) => void;
  onCustomerPhoneChange: (phone: string) => void;
  onCustomerNameChange: (name: string) => void;
  onIssuedTicket: (ticket: ProjectedPublicTicket) => void;
  onDynamicQrExpired: () => void;
}

interface WalkInErrorPayload {
  errorCode?: string;
  message?: string;
  data?: Record<string, string>;
}

interface DuplicateRecoveryState {
  status: 'loading' | 'found' | 'not_found';
  existingTicketCode: string | null;
}

const PHONE_REGEX = /^[0-9]{10}$/;

/**
 * `Lấy số vãng lai` tab on `/<tenantSlug>/check-in` (Ticket 05, ISS-010 §C5–§C7,
 * ISS-015). Sole public Walk-in Customer entry point; enforces real 10-digit
 * phone (blocking MVP phone-less issuance and `0000000000` placeholder),
 * handles `TICKET_015` duplicate lookup, `TICKET_011` capacity full, and
 * `CHECKIN_005` dynamic QR expiry.
 */
export function WalkInCheckInTab({
  tenantSlug,
  receptionQrToken,
  scopedService,
  availableServices,
  selectedServiceId,
  customerPhone,
  customerName,
  onSelectServiceId,
  onCustomerPhoneChange,
  onCustomerNameChange,
  onIssuedTicket,
  onDynamicQrExpired,
}: WalkInCheckInTabProps) {
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [capacityFull, setCapacityFull] = useState(false);
  const [duplicateState, setDuplicateState] = useState<DuplicateRecoveryState | null>(null);
  const [showPhoneLessHelp, setShowPhoneLessHelp] = useState(false);
  const [showStaffPhoneLessNotice, setShowStaffPhoneLessNotice] = useState(false);

  const effectiveServiceId = scopedService ? scopedService.id : selectedServiceId;

  const lookupExistingWalkInTicket = async (phone: string, serviceId: string) => {
    setDuplicateState({ status: 'loading', existingTicketCode: null });
    try {
      const search = new URLSearchParams({ customerPhone: phone });
      const response = await fetch(
        `/api/public/${encodeURIComponent(tenantSlug)}/tickets/recover?${search.toString()}`,
        {
          method: 'GET',
          cache: 'no-store',
        }
      );

      if (!response.ok) {
        setDuplicateState({ status: 'not_found', existingTicketCode: null });
        return;
      }

      const json = (await response.json()) as {
        success?: boolean;
        data?: ProjectedPublicTicket[];
      };
      const tickets = json.data ?? [];
      const matching = tickets.find((item) => item.serviceId === serviceId) ?? tickets[0] ?? null;

      if (matching?.ticketCode) {
        setDuplicateState({ status: 'found', existingTicketCode: matching.ticketCode });
      } else {
        setDuplicateState({ status: 'not_found', existingTicketCode: null });
      }
    } catch {
      setDuplicateState({ status: 'not_found', existingTicketCode: null });
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServiceError(null);
    setPhoneError(null);
    setGeneralError(null);
    setCapacityFull(false);
    setDuplicateState(null);

    if (!effectiveServiceId) {
      setServiceError('Vui lòng chọn dịch vụ bạn cần thực hiện.');
      return;
    }

    const cleanedPhone = customerPhone.trim();
    if (!PHONE_REGEX.test(cleanedPhone)) {
      setPhoneError('Vui lòng nhập số điện thoại gồm đúng 10 chữ số.');
      return;
    }
    if (cleanedPhone === '0000000000') {
      setPhoneError('Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(
        `/api/public/${encodeURIComponent(tenantSlug)}/check-in/walk-in`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            serviceId: effectiveServiceId,
            customerPhone: cleanedPhone,
            ...(customerName.trim() ? { customerName: customerName.trim() } : {}),
            receptionQrToken,
          }),
        }
      );

      const json = (await response.json()) as
        { success: true; data: ProjectedPublicTicket } | WalkInErrorPayload;

      if (!response.ok) {
        const err = json as WalkInErrorPayload;

        if (err.errorCode === 'CHECKIN_005') {
          onDynamicQrExpired();
          return;
        }

        if (err.errorCode === 'TICKET_015') {
          await lookupExistingWalkInTicket(cleanedPhone, effectiveServiceId);
          return;
        }

        if (err.errorCode === 'TICKET_011') {
          setCapacityFull(true);
          return;
        }

        if (err.data?.customerPhone) {
          setPhoneError(err.data.customerPhone);
          return;
        }

        setGeneralError(err.message ?? 'Không thể lấy số trực tiếp lúc này. Vui lòng thử lại sau.');
        return;
      }

      const issued = (json as { success: true; data: ProjectedPublicTicket }).data;
      onIssuedTicket(issued);
    } catch {
      setGeneralError('Không thể kết nối đến hệ thống lấy số trực tiếp. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUseCompanionPhone = () => {
    setShowPhoneLessHelp(false);
    setShowStaffPhoneLessNotice(false);
    phoneInputRef.current?.focus();
  };

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
        {/* Service Picker or Locked Scoped Service */}
        <div className="space-y-2">
          <p className="text-sm font-medium text-nt-ink">Dịch vụ</p>
          {scopedService ? (
            <div
              data-scoped-service="true"
              className="rounded-nt-control border border-nt-brand-border bg-nt-brand-wash/50 p-3.5"
            >
              <p className="text-sm font-semibold text-nt-ink">{scopedService.serviceName}</p>
              <p className="mt-0.5 text-xs text-nt-ink-muted">
                {scopedService.standardDuration !== null
                  ? `Thời lượng dự kiến ${scopedService.standardDuration} phút`
                  : 'Dịch vụ gắn cố định tại điểm tiếp đón này'}
                {scopedService.price !== null ? ` · ${formatVnd(scopedService.price)}` : ''}
              </p>
            </div>
          ) : (
            <div className="space-y-2" role="radiogroup" aria-label="Chọn dịch vụ">
              {availableServices.length === 0 ? (
                <p className="rounded-nt-control border border-nt-rule bg-nt-paper p-3 text-sm text-nt-ink-muted">
                  Hiện chưa có dịch vụ khả dụng tại điểm tiếp đón này.
                </p>
              ) : (
                availableServices.map((service) => {
                  const selected = selectedServiceId === service.id;
                  return (
                    <button
                      key={service.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onSelectServiceId(service.id)}
                      className={cn(
                        'flex min-h-12 w-full items-center justify-between gap-3 rounded-nt-control border px-3.5 py-2.5 text-left transition-colors',
                        selected
                          ? 'border-nt-brand bg-nt-brand-wash text-nt-ink'
                          : 'border-nt-rule bg-nt-surface text-nt-ink hover:border-nt-rule-strong'
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold">
                          {service.serviceName}
                        </span>
                        {service.standardDuration !== null ? (
                          <span className="block text-xs text-nt-ink-muted">
                            {service.standardDuration} phút
                          </span>
                        ) : null}
                      </span>
                      {service.price !== null ? (
                        <span className="font-tabular shrink-0 text-xs font-semibold text-nt-brand">
                          {formatVnd(service.price)}
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          )}
          {serviceError ? (
            <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
              {serviceError}
            </p>
          ) : null}
        </div>

        {/* Phone Field */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="walkin-phone" className="block text-sm font-medium text-nt-ink">
              Số điện thoại (bắt buộc, 10 chữ số)
            </label>
            <button
              type="button"
              onClick={() => setShowPhoneLessHelp((open) => !open)}
              className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-nt-brand hover:underline"
            >
              <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Không có số điện thoại?</span>
            </button>
          </div>
          <input
            ref={phoneInputRef}
            id="walkin-phone"
            name="customerPhone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            maxLength={10}
            value={customerPhone}
            onChange={(e) => onCustomerPhoneChange(e.target.value)}
            placeholder="0901234567"
            className="min-h-12 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3.5 text-base text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
          />
          {phoneError ? (
            <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
              {phoneError}
            </p>
          ) : null}
        </div>

        {/* Phone-less Walk-in Guidance (ISS-010 §C7) */}
        {showPhoneLessHelp ? (
          <div
            data-phoneless-guidance="true"
            className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-paper p-4 text-sm"
          >
            <p className="font-semibold text-nt-ink">
              Số điện thoại là bắt buộc để phát hành và khôi phục phiếu
            </p>
            <p className="text-xs leading-relaxed text-nt-ink-muted">
              Hệ thống hiện chưa hỗ trợ cấp phiếu vãng lai không có số điện thoại. Vui lòng chọn một
              trong hai hướng dẫn bên dưới:
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={handleUseCompanionPhone}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-nt-control border border-nt-brand bg-nt-surface px-3.5 text-xs font-semibold text-nt-brand hover:bg-nt-brand-wash"
              >
                <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Dùng số của người đi cùng</span>
              </button>
              <button
                type="button"
                onClick={() => setShowStaffPhoneLessNotice(true)}
                className="inline-flex min-h-11 items-center justify-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3.5 text-xs font-semibold text-nt-ink-muted hover:bg-nt-well"
              >
                Nhờ nhân viên quầy hỗ trợ
              </button>
            </div>
            {showStaffPhoneLessNotice ? (
              <p
                role="status"
                className="rounded-nt-control border border-nt-amber-border bg-nt-amber-wash p-3 text-xs text-nt-amber-ink"
              >
                Nhân viên quầy cũng không thể phát hành phiếu vãng lai nếu chưa có số điện thoại 10
                chữ số hợp lệ. Vui lòng sử dụng số điện thoại của người thân đi cùng để nhận phiếu.
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Optional Name Field */}
        <div className="space-y-1.5">
          <label htmlFor="walkin-name" className="block text-sm font-medium text-nt-ink">
            Họ và tên (không bắt buộc)
          </label>
          <input
            id="walkin-name"
            name="customerName"
            type="text"
            maxLength={150}
            value={customerName}
            onChange={(e) => onCustomerNameChange(e.target.value)}
            placeholder="Nguyễn Văn A"
            className="min-h-12 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3.5 text-base text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          <Footprints className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isSubmitting ? 'Đang phát hành phiếu...' : 'Lấy số vãng lai'}</span>
        </button>
      </form>

      {/* TICKET_015: Duplicate active walk-in ticket -> lookup & link to Mở phiếu */}
      {duplicateState ? (
        <div
          role="alert"
          data-walkin-recovery="duplicate"
          className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
        >
          <p className="font-semibold">Bạn đã có phiếu đang hoạt động cho dịch vụ này</p>
          {duplicateState.status === 'loading' ? (
            <p>Đang tìm lại phiếu hiện tại của bạn...</p>
          ) : duplicateState.status === 'found' && duplicateState.existingTicketCode ? (
            <>
              <p>
                Phiếu <strong className="font-tabular">{duplicateState.existingTicketCode}</strong>{' '}
                vẫn đang hoạt động. Bạn có thể mở lại phiếu ngay bên dưới.
              </p>
              <Link
                href={`/${encodeURIComponent(tenantSlug)}/tickets/${encodeURIComponent(duplicateState.existingTicketCode)}`}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast"
              >
                <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Mở phiếu</span>
              </Link>
            </>
          ) : (
            <p>
              Không tìm thấy mã phiếu tự động. Vui lòng nhờ nhân viên quầy kiểm tra lại phiếu đang
              hoạt động của bạn.
            </p>
          )}
        </div>
      ) : null}

      {/* TICKET_011: Capacity full -> link to booking + staff help (zero retry loop) */}
      {capacityFull ? (
        <div
          role="alert"
          data-walkin-recovery="capacity_full"
          className="space-y-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Hiện chưa thể lấy số trực tiếp</p>
              <p>
                Dịch vụ này hiện không còn ca mở hoặc đã hết lượt tiếp nhận trực tiếp hôm nay. Bạn
                có thể đặt lịch hẹn cho ngày khác hoặc nhờ nhân viên quầy hỗ trợ.
              </p>
            </div>
          </div>
          <Link
            href={`/${encodeURIComponent(tenantSlug)}/book`}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast"
          >
            <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Đặt lịch hẹn cho ngày khác</span>
          </Link>
        </div>
      ) : null}

      {generalError ? (
        <div
          role="alert"
          className="rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash p-3 text-sm text-nt-crimson-ink"
        >
          {generalError}
        </div>
      ) : null}
    </div>
  );
}
