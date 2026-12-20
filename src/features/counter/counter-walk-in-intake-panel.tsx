'use client';

import { AlertCircle, Footprints, HelpCircle, RefreshCw, Search, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';

import { issueDeskWalkIn } from './counter-intake-api';
import {
  DESK_MISSING_RECEPTION_POINT_MESSAGE,
  type CounterReceptionPoint,
} from './counter-intake.schema';
import {
  buildTicketRecoveryHref,
  readCounterIntakeError,
  resolveWalkInServiceId,
  validateCounterWalkInPhone,
} from './counter-intake-view';
import { resolveCounterErrorMessage } from './counter-queue-view';
import type { CounterService, CounterTicket } from './counter-snapshot.schema';

type WalkInPanelState =
  | { kind: 'checkin003'; message: string }
  | { kind: 'expired'; message: string }
  | { kind: 'capacity_full'; message: string }
  | {
      kind: 'duplicate';
      message: string;
      customerPhone: string;
      serviceId: string | null;
    }
  | { kind: 'general'; message: string };

export interface CounterWalkInIntakePanelProps {
  tenantSlug: string;
  selectedPoint: CounterReceptionPoint | null;
  scopedServiceId: string | null;
  activeServices: CounterService[];
  serviceId: string;
  onServiceChange: (serviceId: string) => void;
  onIssued: (ticket: CounterTicket) => void;
  onSubmissionStart: () => void;
  onReloadReceptionPoints: () => void;
}

/**
 * Walk-in Queue Ticket issuance form and recovery panels for Counter Staff
 * desk intake, scoped to the selected Reception Point Service when present.
 */
export function CounterWalkInIntakePanel({
  tenantSlug,
  selectedPoint,
  scopedServiceId,
  activeServices,
  serviceId,
  onServiceChange,
  onIssued,
  onSubmissionStart,
  onReloadReceptionPoints,
}: CounterWalkInIntakePanelProps) {
  const [walkInPhone, setWalkInPhone] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serviceError, setServiceError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [showPhoneLessHelp, setShowPhoneLessHelp] = useState(false);
  const [panel, setPanel] = useState<WalkInPanelState | null>(null);
  const phoneInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPointId = selectedPoint?.id ?? null;
  const previousPointIdRef = useRef(selectedPointId);
  useEffect(() => {
    if (previousPointIdRef.current === selectedPointId) {
      return;
    }
    previousPointIdRef.current = selectedPointId;
    setPanel(null);
    setPhoneError(null);
    setServiceError(null);
  }, [selectedPointId]);

  const submitWalkIn = async () => {
    setServiceError(null);
    setPhoneError(null);
    setPanel(null);
    onSubmissionStart();
    if (!selectedPoint) {
      setPanel({ kind: 'general', message: DESK_MISSING_RECEPTION_POINT_MESSAGE });
      return;
    }
    const effectiveServiceId = resolveWalkInServiceId(selectedPoint, serviceId);
    if (!effectiveServiceId) {
      setServiceError('Vui lòng chọn dịch vụ.');
      return;
    }
    const validationError = validateCounterWalkInPhone(walkInPhone);
    if (validationError) {
      setPhoneError(validationError);
      phoneInputRef.current?.focus();
      return;
    }

    const cleanedPhone = walkInPhone.trim();
    const cleanedName = walkInName.trim();
    setIsSubmitting(true);
    try {
      const ticket = await issueDeskWalkIn({
        receptionPointId: selectedPoint.id,
        serviceId: effectiveServiceId,
        customerPhone: cleanedPhone,
        ...(cleanedName ? { customerName: cleanedName } : {}),
      });
      onIssued(ticket);
      setWalkInPhone('');
      setWalkInName('');
      setShowPhoneLessHelp(false);
    } catch (caught) {
      const info = readCounterIntakeError(caught);
      const code = info?.errorCode;
      if (code === 'CHECKIN_003') {
        setPanel({
          kind: 'checkin003',
          message:
            info?.message ??
            'Điểm tiếp đón hiện đang tạm ngưng. Vui lòng chọn Điểm tiếp đón khác đang hoạt động.',
        });
        return;
      }
      if (code === 'CHECKIN_005') {
        setPanel({
          kind: 'expired',
          message:
            info?.message ??
            'Mã QR điểm tiếp đón đã hết hạn. Vui lòng thử lại để lấy mã mới tại quầy.',
        });
        return;
      }
      if (code === 'TICKET_011') {
        setPanel({
          kind: 'capacity_full',
          message: info?.message ?? 'Hiện chưa thể lấy số trực tiếp cho dịch vụ này.',
        });
        return;
      }
      if (code === 'TICKET_015') {
        setPanel({
          kind: 'duplicate',
          message:
            info?.message ??
            'Số điện thoại này hiện đã có phiếu thứ tự đang hoạt động cho dịch vụ đã chọn.',
          customerPhone: cleanedPhone,
          serviceId: effectiveServiceId,
        });
        return;
      }
      const phoneFieldError = info?.fieldErrors?.customerPhone;
      if (phoneFieldError) {
        setPhoneError(phoneFieldError);
        return;
      }
      const serviceFieldError = info?.fieldErrors?.serviceId;
      if (serviceFieldError) {
        setServiceError(serviceFieldError);
        return;
      }
      setPanel({
        kind: 'general',
        message: resolveCounterErrorMessage(
          caught,
          'Không thể phát hành phiếu vãng lai. Vui lòng thử lại.'
        ),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleWalkInFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submitWalkIn();
  };

  const handleUseCompanionPhone = () => {
    setShowPhoneLessHelp(false);
    phoneInputRef.current?.focus();
  };

  return (
    <>
      <form onSubmit={handleWalkInFormSubmit} className="space-y-3" noValidate>
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-nt-ink">Dịch vụ</p>
          {scopedServiceId ? (
            <div
              data-scoped-service="true"
              className="rounded-nt-control border border-nt-brand-border bg-nt-brand-wash/50 p-3"
            >
              <p className="text-sm font-semibold text-nt-ink">
                {selectedPoint?.serviceName ?? scopedServiceId}
              </p>
              <p className="mt-0.5 text-xs text-nt-ink-muted">
                Dịch vụ được gắn cố định theo Điểm tiếp đón đã chọn.
              </p>
            </div>
          ) : (
            <select
              id="intake-walkin-service"
              aria-label="Dịch vụ"
              value={serviceId}
              onChange={(event) => onServiceChange(event.target.value)}
              disabled={!selectedPoint || isSubmitting}
              className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink focus:border-nt-brand focus:outline-none disabled:opacity-60"
            >
              <option value="">Chọn dịch vụ</option>
              {activeServices.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.serviceName}
                </option>
              ))}
            </select>
          )}
          {serviceError ? (
            <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
              {serviceError}
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="intake-walkin-phone" className="block text-sm font-medium text-nt-ink">
              Số điện thoại (bắt buộc, 10 chữ số)
            </label>
            <button
              type="button"
              disabled={!selectedPoint}
              onClick={() => setShowPhoneLessHelp((open) => !open)}
              className="inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-nt-brand hover:underline disabled:opacity-60"
            >
              <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Không có số điện thoại?</span>
            </button>
          </div>
          <input
            ref={phoneInputRef}
            id="intake-walkin-phone"
            name="customerPhone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            maxLength={10}
            value={walkInPhone}
            onChange={(event) => setWalkInPhone(event.target.value)}
            disabled={!selectedPoint || isSubmitting}
            placeholder="0901234567"
            className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none disabled:opacity-60"
          />
          {phoneError ? (
            <p role="alert" className="text-xs font-medium text-nt-crimson-ink">
              {phoneError}
            </p>
          ) : null}
        </div>

        {showPhoneLessHelp ? (
          <div
            data-phoneless-guidance="true"
            className="space-y-3 rounded-nt-pane border border-nt-rule bg-nt-paper p-4 text-sm"
          >
            <p className="font-semibold text-nt-ink">
              Số điện thoại là bắt buộc để phát hành và khôi phục phiếu
            </p>
            <p className="text-xs leading-relaxed text-nt-ink-muted">
              MVP hiện chưa hỗ trợ cấp phiếu vãng lai không có số điện thoại. Nhân viên quầy không
              thể phát hành phiếu với số điện thoại giữ chỗ{' '}
              <span className="font-mono">0000000000</span>; vui lòng dùng số điện thoại 10 chữ số
              của người đi cùng.
            </p>
            <button
              type="button"
              onClick={handleUseCompanionPhone}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-nt-control border border-nt-brand bg-nt-surface px-3.5 text-xs font-semibold text-nt-brand hover:bg-nt-brand-wash"
            >
              <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Dùng số của người đi cùng</span>
            </button>
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="intake-walkin-name" className="block text-sm font-medium text-nt-ink">
            Họ và tên (không bắt buộc)
          </label>
          <input
            id="intake-walkin-name"
            name="customerName"
            type="text"
            maxLength={150}
            value={walkInName}
            onChange={(event) => setWalkInName(event.target.value)}
            disabled={!selectedPoint || isSubmitting}
            placeholder="Nguyễn Văn A"
            className="min-h-11 w-full rounded-nt-control border border-nt-rule-strong bg-nt-surface px-3 text-sm text-nt-ink placeholder:text-nt-ink-subtle focus:border-nt-brand focus:outline-none disabled:opacity-60"
          />
        </div>

        <button
          type="submit"
          disabled={!selectedPoint || isSubmitting}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          <Footprints className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isSubmitting ? 'Đang phát hành phiếu...' : 'Lấy số vãng lai'}</span>
        </button>
      </form>

      {panel?.kind === 'capacity_full' ? (
        <div
          role="alert"
          data-walkin-recovery="capacity_full"
          className="space-y-2 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Hiện chưa thể lấy số trực tiếp</p>
              <p>{panel.message}</p>
            </div>
          </div>
        </div>
      ) : null}

      {panel?.kind === 'duplicate' ? (
        <div
          role="alert"
          data-walkin-recovery="duplicate"
          className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
        >
          <p className="font-semibold">Số điện thoại đã có phiếu đang hoạt động</p>
          <p>{panel.message}</p>
          <Link
            href={buildTicketRecoveryHref(tenantSlug, {
              customerPhone: panel.customerPhone,
              serviceId: panel.serviceId,
            })}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-nt-control bg-nt-tenant-brand px-4 text-sm font-semibold text-nt-tenant-brand-contrast"
          >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Mở phiếu đang hoạt động</span>
          </Link>
        </div>
      ) : null}

      {panel?.kind === 'expired' ? (
        <div
          role="alert"
          data-walkin-recovery="expired"
          className="space-y-3 rounded-nt-pane border border-nt-amber-border bg-nt-amber-wash p-4 text-sm text-nt-amber-ink"
        >
          <p className="font-semibold">Mã QR Điểm tiếp đón đã hết hạn</p>
          <p>{panel.message}</p>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => void submitWalkIn()}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-amber-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well disabled:opacity-60"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Thử lại</span>
          </button>
        </div>
      ) : null}

      {panel?.kind === 'checkin003' ? (
        <div
          role="alert"
          data-walkin-recovery="inactive"
          className="space-y-3 rounded-nt-pane border border-nt-crimson-border bg-nt-crimson-wash p-4 text-sm text-nt-crimson-ink"
        >
          <p className="font-semibold">Điểm tiếp đón đang tạm ngưng</p>
          <p>{panel.message}</p>
          <button
            type="button"
            onClick={onReloadReceptionPoints}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-nt-control border border-nt-crimson-border bg-nt-surface px-4 text-sm font-semibold text-nt-ink hover:bg-nt-well"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Tải lại Điểm tiếp đón</span>
          </button>
        </div>
      ) : null}

      {panel?.kind === 'general' ? (
        <Alert
          variant="destructive"
          data-walkin-recovery="general"
          data-testid="walkin-general-error"
        >
          <AlertDescription>{panel.message}</AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}
