'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, ArrowRight, CalendarCheck, Phone, Search, Ticket } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { CustomerPageHeader } from '@/features/customer/customer-page-header';
import {
  CustomerMainSurface,
  useCustomerWebShell,
} from '@/features/customer/customer-web-shell-context';
import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';
import { readTicketLedger, type TicketLedgerEntry } from '@/lib/ledger/ticket-ledger';
import { saveTicketAccessToken } from '@/lib/tickets/ticket-access-token';

export interface TicketRecoveryScreenProps {
  tenantSlug: string;
  tenantName: string;
  todayWorkDate?: string;
  initialPhone?: string;
  initialServiceId?: string;
}

interface RecoverErrorPayload {
  errorCode?: string;
  message?: string;
}

interface RecoverSuccessPayload {
  success: true;
  data: ProjectedPublicTicket[];
}

const PHONE_REGEX = /^[0-9]{10}$/;

const ticketRecoveryFormSchema = z.object({
  customerPhone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, 'Vui lòng nhập số điện thoại gồm đúng 10 chữ số.'),
});

type TicketRecoveryFormInput = z.input<typeof ticketRecoveryFormSchema>;
type TicketRecoveryFormOutput = z.output<typeof ticketRecoveryFormSchema>;

const EMPTY_RECOVERY_ANNOUNCEMENT = 'Không tìm thấy phiếu đang hoạt động hôm nay.';

type RecoveryLookupResult =
  | { kind: 'ok'; tickets: ProjectedPublicTicket[] }
  | { kind: 'empty' }
  | { kind: 'error'; message: string };

async function fetchRecoveredTickets(
  tenantSlug: string,
  customerPhone: string
): Promise<RecoveryLookupResult> {
  try {
    const search = new URLSearchParams({ customerPhone });
    const response = await fetch(
      `/api/public/${encodeURIComponent(tenantSlug)}/tickets/recover?${search.toString()}`,
      {
        method: 'GET',
        cache: 'no-store',
      }
    );

    const payload = (await response.json()) as RecoverSuccessPayload | RecoverErrorPayload;

    if (!response.ok) {
      const err = payload as RecoverErrorPayload;
      if (response.status === 404 || err.errorCode === 'TICKET_009') {
        return { kind: 'empty' };
      }
      return {
        kind: 'error',
        message: err.message ?? 'Không thể tra cứu phiếu lúc này. Vui lòng thử lại sau.',
      };
    }

    const list = (payload as RecoverSuccessPayload).data ?? [];
    for (const item of list) {
      if (item.ticketAccessToken) {
        saveTicketAccessToken(tenantSlug, item.ticketCode, item.ticketAccessToken);
      }
    }
    return { kind: 'ok', tickets: list };
  } catch {
    return {
      kind: 'error',
      message: 'Không thể kết nối đến nền tảng tra cứu phiếu. Vui lòng thử lại sau.',
    };
  }
}

/**
 * Queue Ticket recovery screen (`/<tenantSlug>/tickets/recover`).
 * Renders same-day `Phiếu của bạn` entries from `nt.tickets.v1` first
 * (partitioned by `tenantCode` and `workDate`), followed by a secondary
 * 10-digit phone lookup calling `GET /api/public/[tenantSlug]/tickets/recover`.
 */
export function TicketRecoveryScreen({
  tenantSlug,
  tenantName,
  todayWorkDate,
  initialPhone,
  initialServiceId,
}: TicketRecoveryScreenProps) {
  const { announce } = useLiveAnnouncer();
  const normalizedInitialPhone = initialPhone?.trim() ?? '';
  const normalizedInitialServiceId = initialServiceId?.trim() || null;

  const [deviceTickets] = useState<TicketLedgerEntry[]>(() =>
    readTicketLedger(tenantSlug, { todayWorkDate })
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isEmptyResult, setIsEmptyResult] = useState(false);
  const [isLookingUp, setIsLookingUp] = useState(() => PHONE_REGEX.test(normalizedInitialPhone));
  const [recoveredTickets, setRecoveredTickets] = useState<ProjectedPublicTicket[]>([]);
  const [activeServiceId, setActiveServiceId] = useState<string | null>(normalizedInitialServiceId);
  const [showAllTickets, setShowAllTickets] = useState(false);
  const [hasEditedPhone, setHasEditedPhone] = useState(false);

  const isMountedRef = useRef(true);
  const hasAutoSubmittedRef = useRef(false);
  const lookupRequestIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<TicketRecoveryFormInput, unknown, TicketRecoveryFormOutput>({
    resolver: zodResolver(ticketRecoveryFormSchema),
    defaultValues: {
      customerPhone: normalizedInitialPhone,
    },
  });

  const applyLookupResult = useCallback(
    (result: RecoveryLookupResult) => {
      if (result.kind === 'empty') {
        setRecoveredTickets([]);
        setIsEmptyResult(true);
        announce(EMPTY_RECOVERY_ANNOUNCEMENT, 'polite');
      } else if (result.kind === 'error') {
        setRecoveredTickets([]);
        setSubmitError(result.message);
      } else {
        setRecoveredTickets(result.tickets);
        setIsEmptyResult(result.tickets.length === 0);
        announce(
          result.tickets.length === 0
            ? EMPTY_RECOVERY_ANNOUNCEMENT
            : `Tìm thấy ${result.tickets.length} phiếu đang hoạt động hôm nay.`,
          'polite'
        );
      }
      setIsLookingUp(false);
    },
    [announce]
  );

  useEffect(() => {
    if (hasAutoSubmittedRef.current || !PHONE_REGEX.test(normalizedInitialPhone)) {
      return;
    }
    hasAutoSubmittedRef.current = true;
    const requestId = ++lookupRequestIdRef.current;
    void fetchRecoveredTickets(tenantSlug, normalizedInitialPhone).then((result) => {
      if (!isMountedRef.current || lookupRequestIdRef.current !== requestId) {
        return;
      }
      applyLookupResult(result);
    });
  }, [applyLookupResult, normalizedInitialPhone, tenantSlug]);

  const onValidSubmit = async (values: TicketRecoveryFormOutput) => {
    if (hasEditedPhone || values.customerPhone !== normalizedInitialPhone) {
      setActiveServiceId(null);
      setShowAllTickets(false);
    }
    setIsLookingUp(true);
    setSubmitError(null);
    setIsEmptyResult(false);
    const requestId = ++lookupRequestIdRef.current;
    const result = await fetchRecoveredTickets(tenantSlug, values.customerPhone);
    if (!isMountedRef.current || lookupRequestIdRef.current !== requestId) {
      return;
    }
    applyLookupResult(result);
  };

  const handleInvalidSubmit = () => {
    setSubmitError(null);
    setIsEmptyResult(false);
  };

  const { matchingTickets, otherTickets } = useMemo(() => {
    if (!activeServiceId) {
      return { matchingTickets: [] as ProjectedPublicTicket[], otherTickets: recoveredTickets };
    }
    const matching: ProjectedPublicTicket[] = [];
    const others: ProjectedPublicTicket[] = [];
    for (const ticket of recoveredTickets) {
      if (ticket.serviceId?.trim() === activeServiceId) {
        matching.push(ticket);
      } else {
        others.push(ticket);
      }
    }
    return { matchingTickets: matching, otherTickets: others };
  }, [activeServiceId, recoveredTickets]);

  const hasServiceFilter = activeServiceId !== null;
  const hasMatchingServiceTickets = hasServiceFilter && matchingTickets.length > 0;
  const isServiceFilterFallback =
    hasServiceFilter && recoveredTickets.length > 0 && matchingTickets.length === 0;
  const displayedTickets = useMemo(() => {
    if (!hasServiceFilter) {
      return recoveredTickets;
    }
    if (matchingTickets.length === 0) {
      return recoveredTickets;
    }
    return showAllTickets ? [...matchingTickets, ...otherTickets] : matchingTickets;
  }, [hasServiceFilter, matchingTickets, otherTickets, recoveredTickets, showAllTickets]);

  const { isInsideShell } = useCustomerWebShell();
  const isBusy = isSubmitting || isLookingUp;
  const customerPhoneField = register('customerPhone', {
    onChange: () => {
      setHasEditedPhone(true);
    },
  });

  return (
    <CustomerMainSurface className="min-h-screen bg-nt-customer-canvas px-4 py-6 text-nt-ink sm:py-10">
      <div className="mx-auto w-full max-w-md space-y-6">
        <CustomerPageHeader
          tenantName={tenantName}
          title="Phiếu của bạn"
          description="Mở lại phiếu thứ tự hôm nay trên thiết bị này hoặc tra cứu bằng số điện thoại đã đăng ký."
          eyebrowClassName="text-nt-ink-muted"
          titleClassName="text-2xl leading-snug"
          descriptionClassName="leading-relaxed"
          leading={
            isInsideShell ? null : (
              <Link
                href={`/${encodeURIComponent(tenantSlug)}`}
                className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-nt-tenant-brand-ink underline-offset-4 hover:underline"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Quay lại trang cơ sở
              </Link>
            )
          }
        />

        {/* Primary Section: Same-Day Device Ledger (nt.tickets.v1) */}
        <section
          aria-labelledby="device-tickets-heading"
          className="rounded-nt-pane border border-nt-rule bg-nt-customer-card p-5"
        >
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-nt-brand-ink" aria-hidden="true" />
            <h2 id="device-tickets-heading" className="text-base font-semibold text-nt-ink">
              Phiếu trên thiết bị hôm nay
            </h2>
          </div>

          {deviceTickets.length === 0 ? (
            <p className="mt-3 text-sm text-nt-ink-muted">
              Chưa có phiếu thứ tự nào được lưu trên thiết bị này hôm nay.
            </p>
          ) : (
            <ul className="mt-3 space-y-2.5" data-device-ticket-list="true">
              {deviceTickets.map((entry) => (
                <li key={entry.ticketCode}>
                  <Link
                    href={`/${encodeURIComponent(tenantSlug)}/tickets/${encodeURIComponent(entry.ticketCode)}`}
                    className="flex min-h-14 items-center justify-between gap-3 rounded-nt-control border border-nt-rule-strong bg-nt-paper px-4 py-3 transition-colors hover:border-nt-brand-border"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-tabular text-lg font-bold text-nt-ink">
                          {entry.ticketCode}
                        </span>
                        {entry.customerType ? (
                          <SemanticStatusBadge status={entry.customerType} />
                        ) : null}
                      </div>
                      <p className="truncate text-xs text-nt-ink-muted">{entry.serviceName}</p>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-nt-ink-muted" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Secondary Section: 10-Digit Phone Lookup */}
        <section
          aria-labelledby="phone-recover-heading"
          className="rounded-nt-pane border border-nt-rule bg-nt-customer-card p-5"
        >
          <div className="flex items-center gap-2">
            <Phone className="h-4 w-4 text-nt-brand-ink" aria-hidden="true" />
            <h2 id="phone-recover-heading" className="text-base font-semibold text-nt-ink">
              Tra cứu bằng số điện thoại
            </h2>
          </div>

          <form
            onSubmit={(event) => {
              void handleSubmit(onValidSubmit, handleInvalidSubmit)(event);
            }}
            className="mt-4 space-y-4"
            noValidate
          >
            <FormField
              id="recover-phone"
              label="Số điện thoại (10 chữ số)"
              required
              error={errors.customerPhone?.message}
              errorRole="alert"
              labelClassName="text-sm font-medium"
            >
              <Input
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                maxLength={10}
                placeholder="0901234567"
                className="min-h-12 text-base"
                {...customerPhoneField}
              />
            </FormField>

            <Button
              type="submit"
              size="lg"
              disabled={isBusy}
              className="w-full bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
            >
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isBusy ? 'Đang tìm phiếu...' : 'Tìm phiếu đang hoạt động'}</span>
            </Button>
          </form>

          {submitError ? (
            <div
              role="alert"
              className="mt-4 rounded-nt-control border border-nt-crimson-border bg-nt-crimson-wash p-3 text-sm text-nt-crimson-ink"
            >
              {submitError}
            </div>
          ) : null}

          {isEmptyResult ? (
            <div
              data-recover-empty="true"
              className="mt-4 space-y-3 rounded-nt-control border border-nt-rule bg-nt-paper p-4 text-sm"
            >
              <p className="font-semibold text-nt-ink">
                Không tìm thấy phiếu đang hoạt động hôm nay
              </p>
              <p className="text-nt-ink-muted">
                Bạn có thể quét mã QR tại điểm tiếp đón để lấy số trực tiếp hoặc đặt lịch hẹn cho
                khung giờ phù hợp.
              </p>
              <Link
                href={`/${encodeURIComponent(tenantSlug)}/book`}
                className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-nt-brand-ink hover:underline"
              >
                <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Đặt lịch hẹn</span>
              </Link>
            </div>
          ) : null}

          {isServiceFilterFallback ? (
            <div
              data-service-filter-fallback="true"
              className="mt-4 rounded-nt-control border border-nt-amber-border bg-nt-amber-wash p-3 text-sm text-nt-amber-ink"
            >
              Không tìm thấy phiếu khớp với dịch vụ đã chọn. Đang hiển thị tất cả{' '}
              {recoveredTickets.length} phiếu đang hoạt động của số điện thoại này.
            </div>
          ) : null}

          {hasMatchingServiceTickets && otherTickets.length > 0 ? (
            <div
              data-service-filter-controls="true"
              className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-nt-control border border-nt-rule bg-nt-paper px-3 py-2 text-xs text-nt-ink-muted"
            >
              <span>
                {showAllTickets
                  ? `Đang hiển thị tất cả ${recoveredTickets.length} phiếu (ưu tiên dịch vụ đã chọn).`
                  : `Đang lọc theo dịch vụ đã chọn (${matchingTickets.length}/${recoveredTickets.length} phiếu).`}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowAllTickets((prev) => !prev)}
              >
                {showAllTickets
                  ? 'Chỉ xem dịch vụ đã chọn'
                  : `Xem tất cả phiếu (${recoveredTickets.length})`}
              </Button>
            </div>
          ) : null}

          {displayedTickets.length > 0 ? (
            <ul className="mt-4 space-y-2.5" data-recovered-ticket-list="true">
              {displayedTickets.map((ticket) => {
                const isMatchingService =
                  hasMatchingServiceTickets && ticket.serviceId?.trim() === activeServiceId;

                return (
                  <li
                    key={ticket.ticketCode}
                    data-matching-service={isMatchingService ? 'true' : 'false'}
                  >
                    <Link
                      href={`/${encodeURIComponent(tenantSlug)}/tickets/${encodeURIComponent(ticket.ticketCode)}`}
                      className={
                        isMatchingService
                          ? 'flex min-h-14 items-center justify-between gap-3 rounded-nt-control border-2 border-nt-brand-border bg-nt-brand-wash/60 px-4 py-3 transition-colors hover:border-nt-brand'
                          : 'flex min-h-14 items-center justify-between gap-3 rounded-nt-control border border-nt-brand-border bg-nt-brand-wash/40 px-4 py-3 transition-colors hover:border-nt-brand-border'
                      }
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-tabular text-lg font-bold text-nt-ink">
                            {ticket.ticketCode}
                          </span>
                          <SemanticStatusBadge status={ticket.status} />
                          {isMatchingService ? (
                            <span
                              data-service-match-badge="true"
                              className="inline-flex items-center rounded-nt-pill border border-nt-brand-border bg-nt-paper px-2 py-0.5 text-xs font-semibold text-nt-brand-ink"
                            >
                              Dịch vụ đã chọn
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 truncate text-xs text-nt-ink-muted">
                          {ticket.serviceName ?? 'Dịch vụ tại quầy'}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-nt-brand-ink">
                        Mở phiếu
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      </div>
    </CustomerMainSurface>
  );
}
