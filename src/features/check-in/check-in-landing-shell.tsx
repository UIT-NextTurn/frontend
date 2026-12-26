'use client';

import { MapPin, Ticket } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AppointmentCheckInTab } from '@/features/check-in/appointment-check-in-tab';
import {
  clearCheckInDraft,
  readCheckInDraft,
  saveCheckInDraft,
  type CheckInTab,
} from '@/features/check-in/check-in-draft';
import { CheckInRecoveryView } from '@/features/check-in/check-in-recovery-views';
import type {
  CheckInTerminalRecoveryKind,
  ResolvedReceptionContext,
} from '@/features/check-in/check-in.types';
import { WalkInCheckInTab } from '@/features/check-in/walk-in-check-in-tab';
import type { ProjectedPublicTicket } from '@/lib/bff/public-projections';
import { formatLocalWorkDate, recordTicketLedgerEntry } from '@/lib/ledger/ticket-ledger';
import { saveTicketAccessToken } from '@/lib/tickets/ticket-access-token';

export interface CheckInLandingShellProps {
  tenantSlug: string;
  tenantName: string;
  initialToken: string;
  initialServiceId?: string;
}

interface ResolveErrorPayload {
  errorCode?: string;
  message?: string;
}

function chooseInitialTab(context: ResolvedReceptionContext, preferred?: CheckInTab): CheckInTab {
  if (preferred === 'appointment' && context.supportsAppointmentCheckIn) {
    return 'appointment';
  }
  if (preferred === 'walkin' && context.supportsWalkIn) {
    return 'walkin';
  }
  if (context.supportsAppointmentCheckIn) {
    return 'appointment';
  }
  return 'walkin';
}

/**
 * Mobile-first Reception Point QR check-in landing shell (`/<tenantSlug>/check-in`).
 * Resolves `?token=` via BFF before revealing any actions, restores/saves
 * `sessionStorage` drafts keyed by `receptionPointId` across `CHECKIN_005`
 * rotations, and hosts the Appointment and Walk-In tabs.
 */
export function CheckInLandingShell({
  tenantSlug,
  tenantName,
  initialToken,
  initialServiceId = '',
}: CheckInLandingShellProps) {
  const router = useRouter();
  const trimmedToken = initialToken.trim();

  const [isLoading, setIsLoading] = useState(Boolean(trimmedToken));
  const [resolved, setResolved] = useState<ResolvedReceptionContext | null>(null);
  const [recoveryKind, setRecoveryKind] = useState<CheckInTerminalRecoveryKind | null>(
    trimmedToken ? null : 'missing_token'
  );
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [resolveNonce, setResolveNonce] = useState(0);

  const [activeTab, setActiveTab] = useState<CheckInTab>('appointment');
  const [serviceId, setServiceId] = useState(initialServiceId);
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [appointmentInput, setAppointmentInput] = useState('');

  useEffect(() => {
    if (!trimmedToken) {
      return;
    }

    let cancelled = false;

    const resolveToken = async () => {
      try {
        const search = new URLSearchParams({ token: trimmedToken });
        const response = await fetch(
          `/api/public/${encodeURIComponent(tenantSlug)}/check-in/resolve?${search.toString()}`,
          {
            method: 'GET',
            cache: 'no-store',
          }
        );

        const payload = (await response.json()) as
          { success: true; data: ResolvedReceptionContext } | ResolveErrorPayload;

        if (cancelled) {
          return;
        }

        if (!response.ok) {
          const err = payload as ResolveErrorPayload;
          setResolved(null);
          if (err.errorCode === 'CHECKIN_005') {
            setRecoveryKind('expired_qr');
          } else if (err.errorCode === 'CHECKIN_003') {
            setRecoveryKind('inactive_point');
          } else if (err.errorCode === 'CHECKIN_004' || err.errorCode === 'CHECKIN_001') {
            setRecoveryKind('invalid_qr');
          } else {
            setRecoveryKind('network_error');
          }
          setIsLoading(false);
          return;
        }

        const context = (payload as { success: true; data: ResolvedReceptionContext }).data;
        setResolved(context);
        setRecoveryKind(null);

        const draft = readCheckInDraft(context.receptionPointId);
        if (draft) {
          setActiveTab(chooseInitialTab(context, draft.activeTab));
          setServiceId(context.scopedService ? context.scopedService.id : draft.serviceId);
          setCustomerPhone(draft.customerPhone);
          setCustomerName(draft.customerName);
          setAppointmentInput(draft.appointmentInput);
        } else {
          setActiveTab(chooseInitialTab(context));
          const initialSvc =
            context.scopedService?.id ??
            (initialServiceId &&
            context.availableServices.some((item) => item.id === initialServiceId)
              ? initialServiceId
              : '');
          setServiceId(initialSvc);
        }

        setIsLoading(false);
      } catch {
        if (cancelled) {
          return;
        }
        setResolved(null);
        setRecoveryKind('network_error');
        setIsLoading(false);
      }
    };

    void resolveToken();

    return () => {
      cancelled = true;
    };
  }, [tenantSlug, trimmedToken, initialServiceId, resolveNonce]);

  const effectiveRecoveryKind: CheckInTerminalRecoveryKind | null = !trimmedToken
    ? 'missing_token'
    : recoveryKind;
  const effectiveLoading = trimmedToken ? isLoading : false;

  const handleDynamicQrExpired = useCallback(() => {
    if (resolved) {
      const saved = saveCheckInDraft(resolved.receptionPointId, {
        activeTab,
        serviceId,
        customerPhone,
        customerName,
        appointmentInput,
      });
      setHasSavedDraft(saved);
    }
    setRecoveryKind('expired_qr');
  }, [resolved, activeTab, serviceId, customerPhone, customerName, appointmentInput]);

  const handleIssuedTicket = useCallback(
    (ticket: ProjectedPublicTicket) => {
      if (resolved) {
        clearCheckInDraft(resolved.receptionPointId);
      }

      if (ticket.ticketAccessToken) {
        saveTicketAccessToken(tenantSlug, ticket.ticketCode, ticket.ticketAccessToken);
      }

      recordTicketLedgerEntry({
        ticketCode: ticket.ticketCode,
        tenantCode: tenantSlug,
        workDate: ticket.workDate ?? formatLocalWorkDate(),
        serviceName: ticket.serviceName ?? 'Dịch vụ tại quầy',
        customerType: ticket.customerType,
      });

      router.push(
        `/${encodeURIComponent(tenantSlug)}/tickets/${encodeURIComponent(ticket.ticketCode)}`
      );
    },
    [resolved, tenantSlug, router]
  );

  const handleSwitchToWalkIn = useCallback(
    (preselectedServiceId?: string | null) => {
      if (preselectedServiceId && resolved && !resolved.scopedService) {
        setServiceId(preselectedServiceId);
      }
      setActiveTab('walkin');
    },
    [resolved]
  );

  const handleManualRetryResolve = useCallback(() => {
    setIsLoading(true);
    setRecoveryKind(null);
    setResolveNonce((nonce) => nonce + 1);
  }, []);

  return (
    <main
      data-tenant-theme="customer"
      className="min-h-screen bg-nt-customer-canvas px-4 py-6 text-nt-ink sm:py-10"
    >
      <div className="mx-auto w-full max-w-md space-y-5">
        <header className="space-y-1">
          <p className="text-sm font-semibold text-nt-ink-muted">{tenantName}</p>
          {resolved && !effectiveRecoveryKind ? (
            <>
              <h1 className="text-2xl font-bold leading-snug text-nt-ink">{resolved.pointName}</h1>
              {resolved.locationLabel ? (
                <p className="inline-flex items-center gap-1.5 text-sm text-nt-ink-muted">
                  <MapPin className="h-4 w-4 shrink-0 text-nt-brand-ink" aria-hidden="true" />
                  <span>{resolved.locationLabel}</span>
                </p>
              ) : null}
            </>
          ) : (
            <h1 className="text-2xl font-bold leading-snug text-nt-ink">
              Làm thủ tục tại điểm tiếp đón
            </h1>
          )}
        </header>

        {effectiveLoading ? (
          <section
            aria-busy="true"
            className="rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-6 text-center"
          >
            <p className="text-sm font-medium text-nt-ink-muted">
              Đang xác thực mã QR điểm tiếp đón...
            </p>
          </section>
        ) : effectiveRecoveryKind ? (
          <CheckInRecoveryView
            tenantSlug={tenantSlug}
            tenantName={tenantName}
            kind={effectiveRecoveryKind}
            hasSavedDraft={hasSavedDraft}
            onRetry={
              effectiveRecoveryKind === 'inactive_point' ||
              effectiveRecoveryKind === 'network_error'
                ? handleManualRetryResolve
                : undefined
            }
          />
        ) : resolved ? (
          <section className="space-y-5 rounded-nt-ticket border border-nt-rule bg-nt-customer-card p-5 sm:p-6">
            {/* Gated Tabs (>= 44x44px touch targets) */}
            {resolved.supportsAppointmentCheckIn || resolved.supportsWalkIn ? (
              <Tabs
                value={activeTab}
                onValueChange={(nextValue) => {
                  if (nextValue === 'appointment' || nextValue === 'walkin') {
                    setActiveTab(nextValue);
                  }
                }}
                className="space-y-5"
              >
                {/* Stacks vertically below sm for 320px reflow while preserving horizontal ArrowLeft/ArrowRight Radix tab navigation */}
                <TabsList
                  aria-label="Hình thức tiếp đón"
                  className="grid w-full grid-cols-1 gap-2 rounded-nt-control bg-nt-well p-1 sm:grid-cols-2"
                >
                  {resolved.supportsAppointmentCheckIn ? (
                    <TabsTrigger
                      value="appointment"
                      className="px-3 text-sm font-semibold text-nt-ink-muted hover:text-nt-ink data-[state=active]:bg-nt-surface data-[state=active]:text-nt-ink data-[state=active]:shadow-xs"
                    >
                      Tôi đã đặt lịch hẹn
                    </TabsTrigger>
                  ) : null}

                  {resolved.supportsWalkIn ? (
                    <TabsTrigger
                      value="walkin"
                      className="px-3 text-sm font-semibold text-nt-ink-muted hover:text-nt-ink data-[state=active]:bg-nt-surface data-[state=active]:text-nt-ink data-[state=active]:shadow-xs"
                    >
                      Lấy số vãng lai
                    </TabsTrigger>
                  ) : null}
                </TabsList>

                {resolved.supportsAppointmentCheckIn ? (
                  <TabsContent value="appointment">
                    <AppointmentCheckInTab
                      tenantSlug={tenantSlug}
                      receptionQrToken={trimmedToken}
                      supportsWalkIn={resolved.supportsWalkIn}
                      appointmentInput={appointmentInput}
                      onAppointmentInputChange={setAppointmentInput}
                      onIssuedTicket={handleIssuedTicket}
                      onDynamicQrExpired={handleDynamicQrExpired}
                      onSwitchToWalkIn={handleSwitchToWalkIn}
                    />
                  </TabsContent>
                ) : null}

                {resolved.supportsWalkIn ? (
                  <TabsContent value="walkin">
                    <WalkInCheckInTab
                      tenantSlug={tenantSlug}
                      receptionQrToken={trimmedToken}
                      scopedService={resolved.scopedService}
                      availableServices={resolved.availableServices}
                      selectedServiceId={serviceId}
                      customerPhone={customerPhone}
                      customerName={customerName}
                      onSelectServiceId={setServiceId}
                      onCustomerPhoneChange={setCustomerPhone}
                      onCustomerNameChange={setCustomerName}
                      onIssuedTicket={handleIssuedTicket}
                      onDynamicQrExpired={handleDynamicQrExpired}
                    />
                  </TabsContent>
                ) : null}
              </Tabs>
            ) : (
              <p className="text-sm text-nt-ink-muted">
                Điểm tiếp đón hiện chưa mở tính năng tiếp đón lịch hẹn hoặc lấy số vãng lai. Vui
                lòng liên hệ nhân viên quầy.
              </p>
            )}
          </section>
        ) : null}

        <div className="flex items-center justify-between px-1">
          <Link
            href={`/${encodeURIComponent(tenantSlug)}/tickets/recover`}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-nt-brand-ink hover:underline"
          >
            <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Phiếu của bạn</span>
          </Link>

          <Link
            href={`/${encodeURIComponent(tenantSlug)}`}
            className="inline-flex min-h-11 items-center text-sm font-medium text-nt-ink-muted hover:text-nt-ink"
          >
            Về trang cơ sở
          </Link>
        </div>
      </div>
    </main>
  );
}
