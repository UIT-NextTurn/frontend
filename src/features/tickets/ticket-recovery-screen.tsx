'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, ArrowRight, CalendarCheck, Phone, Search, Ticket } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { useLiveAnnouncer } from '@/components/ui/live-announcer';
import { SemanticStatusBadge } from '@/components/ui/semantic-status-badge';
import { CustomerMainSurface } from '@/features/customer/customer-web-shell-context';
import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';
import { readTicketLedger, type TicketLedgerEntry } from '@/lib/ledger/ticket-ledger';
import { saveTicketAccessToken } from '@/lib/tickets/ticket-access-token';

export interface TicketRecoveryScreenProps {
  tenantSlug: string;
  tenantName: string;
  todayWorkDate?: string;
}

interface RecoverErrorPayload {
  errorCode?: string;
  message?: string;
}

interface RecoverSuccessPayload {
  success: true;
  data: ProjectedPublicTicket[];
}

const ticketRecoveryFormSchema = z.object({
  customerPhone: z
    .string()
    .trim()
    .regex(/^[0-9]{10}$/, 'Vui lòng nhập số điện thoại gồm đúng 10 chữ số.'),
});

type TicketRecoveryFormInput = z.input<typeof ticketRecoveryFormSchema>;
type TicketRecoveryFormOutput = z.output<typeof ticketRecoveryFormSchema>;

const EMPTY_RECOVERY_ANNOUNCEMENT = 'Không tìm thấy phiếu đang hoạt động hôm nay.';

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
}: TicketRecoveryScreenProps) {
  const { announce } = useLiveAnnouncer();
  const [deviceTickets] = useState<TicketLedgerEntry[]>(() =>
    readTicketLedger(tenantSlug, { todayWorkDate })
  );
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isEmptyResult, setIsEmptyResult] = useState(false);
  const [recoveredTickets, setRecoveredTickets] = useState<ProjectedPublicTicket[]>([]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<TicketRecoveryFormInput, unknown, TicketRecoveryFormOutput>({
    resolver: zodResolver(ticketRecoveryFormSchema),
    defaultValues: {
      customerPhone: '',
    },
  });

  const onValidSubmit = async (values: TicketRecoveryFormOutput) => {
    setSubmitError(null);
    setIsEmptyResult(false);

    try {
      const search = new URLSearchParams({ customerPhone: values.customerPhone });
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
          setRecoveredTickets([]);
          setIsEmptyResult(true);
          announce(EMPTY_RECOVERY_ANNOUNCEMENT, 'polite');
          return;
        }
        setRecoveredTickets([]);
        setSubmitError(err.message ?? 'Không thể tra cứu phiếu lúc này. Vui lòng thử lại sau.');
        return;
      }

      const list = (payload as RecoverSuccessPayload).data ?? [];
      for (const item of list) {
        if (item.ticketAccessToken) {
          saveTicketAccessToken(tenantSlug, item.ticketCode, item.ticketAccessToken);
        }
      }
      setRecoveredTickets(list);
      setIsEmptyResult(list.length === 0);
      announce(
        list.length === 0
          ? EMPTY_RECOVERY_ANNOUNCEMENT
          : `Tìm thấy ${list.length} phiếu đang hoạt động hôm nay.`,
        'polite'
      );
    } catch {
      setRecoveredTickets([]);
      setSubmitError('Không thể kết nối đến nền tảng tra cứu phiếu. Vui lòng thử lại sau.');
    }
  };

  const handleInvalidSubmit = () => {
    setSubmitError(null);
    setIsEmptyResult(false);
  };

  return (
    <CustomerMainSurface className="min-h-screen bg-nt-customer-canvas px-4 py-6 text-nt-ink sm:py-10">
      <div className="mx-auto w-full max-w-md space-y-6">
        <header className="space-y-1">
          <Link
            href={`/${encodeURIComponent(tenantSlug)}`}
            className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-nt-tenant-brand-ink underline-offset-4 hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Quay lại trang cơ sở
          </Link>
          <p className="text-sm font-semibold text-nt-ink-muted">{tenantName}</p>
          <h1 className="text-2xl font-bold leading-snug text-nt-ink">Phiếu của bạn</h1>
          <p className="text-sm leading-relaxed text-nt-ink-muted">
            Mở lại phiếu thứ tự hôm nay trên thiết bị này hoặc tra cứu bằng số điện thoại đã đăng
            ký.
          </p>
        </header>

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
            onSubmit={handleSubmit(onValidSubmit, handleInvalidSubmit)}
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
                {...register('customerPhone')}
              />
            </FormField>

            <Button
              type="submit"
              size="lg"
              disabled={isSubmitting}
              className="w-full bg-nt-tenant-brand text-nt-tenant-brand-contrast hover:bg-nt-tenant-brand/90"
            >
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isSubmitting ? 'Đang tìm phiếu...' : 'Tìm phiếu đang hoạt động'}</span>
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

          {recoveredTickets.length > 0 ? (
            <ul className="mt-4 space-y-2.5" data-recovered-ticket-list="true">
              {recoveredTickets.map((ticket) => (
                <li key={ticket.ticketCode}>
                  <Link
                    href={`/${encodeURIComponent(tenantSlug)}/tickets/${encodeURIComponent(ticket.ticketCode)}`}
                    className="flex min-h-14 items-center justify-between gap-3 rounded-nt-control border border-nt-brand-border bg-nt-brand-wash/40 px-4 py-3 transition-colors hover:border-nt-brand-border"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-tabular text-lg font-bold text-nt-ink">
                          {ticket.ticketCode}
                        </span>
                        <SemanticStatusBadge status={ticket.status} />
                      </div>
                      <p className="truncate text-xs text-nt-ink-muted">
                        {ticket.serviceName ?? 'Dịch vụ tại quầy'}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-nt-brand-ink">
                      Mở phiếu
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </div>
    </CustomerMainSurface>
  );
}
