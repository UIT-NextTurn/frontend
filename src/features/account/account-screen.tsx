'use client';

import { useQueryClient } from '@tanstack/react-query';
import { TriangleExclamationPoint, RefreshCw, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { CustomerPageHeader } from '@/features/customer/customer-page-header';
import { CustomerMainSurface } from '@/features/customer/customer-web-shell-context';
import {
  CustomerAuthApiError,
  inspectCustomerSession,
  logoutCustomerSession,
} from '@/features/customer-auth/customer-otp-client';
import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';
import {
  EmailOtpSheet,
  resetEmailOtpCooldownStore,
} from '@/features/customer-auth/email-otp-sheet';
import { focusRing } from '@/lib/focus-ring';
import {
  clearAllCustomerLedger,
  type CustomerLedgerEntry,
  readLedgerEntries,
} from '@/lib/ledger/customer-ledger';
import { cn } from '@/lib/utils';

import { AccountDeviceClear } from './account-device-clear';
import { AccountLedgerCard } from './account-ledger-card';
import { AccountLookupPanel } from './account-lookup-panel';
import {
  ACCOUNT_LEDGER_SYNC_CONCURRENCY,
  type LedgerSyncState,
  mapWithConcurrency,
  syncLedgerEntry,
} from './ledger-sync';

type SessionState =
  | { kind: 'loading' }
  | { kind: 'authenticated'; session: CustomerSessionPublic }
  | { kind: 'expired' }
  | { kind: 'unauthenticated' }
  | { kind: 'failed'; message: string };

type LedgerSyncStateMap = Record<string, LedgerSyncState>;

export interface AccountScreenProps {
  tenantSlug: string;
  tenantName: string;
}

const DEFAULT_SESSION_ERROR = 'Không thể kiểm tra phiên đăng nhập lúc này. Vui lòng thử lại sau.';
const DEFAULT_CLEAR_ERROR = 'Không thể xóa thiết bị lúc này. Vui lòng thử lại sau.';
const DEVICE_CLEAR_SUCCESS =
  'Đã xóa phiên khách hàng và lịch hẹn lưu trên thiết bị này. Lịch hẹn của bạn vẫn hoạt động và không bị hủy.';

/**
 * Tenant-scoped Customer account surface. It inspects the active Tenant
 * session, renders only that Tenant's `nt.ledger.v1` partition, auto-syncs
 * visible entries with bounded concurrency, and keeps the Email OTP plus
 * code-and-phone lookup recovery path available for expired or missing
 * sessions without overwriting sessions on other Tenants.
 */
export function AccountScreen({ tenantSlug, tenantName }: AccountScreenProps) {
  const queryClient = useQueryClient();
  const ledgerHeadingId = useId();
  const syncGeneration = useRef(0);
  const [sessionState, setSessionState] = useState<SessionState>({ kind: 'loading' });
  const [ledgerEntries, setLedgerEntries] = useState<CustomerLedgerEntry[]>([]);
  const [syncStates, setSyncStates] = useState<LedgerSyncStateMap>({});
  const [lookupOverride, setLookupOverride] = useState<boolean | null>(null);
  const [sessionReloadKey, setSessionReloadKey] = useState(0);
  const [isClearingDevice, setIsClearingDevice] = useState(false);
  const [deviceMessage, setDeviceMessage] = useState<string | null>(null);
  const [deviceError, setDeviceError] = useState<string | null>(null);

  const startLedgerSync = useCallback(
    (ledgerScope: string) => {
      const entries = readLedgerEntries(ledgerScope);
      setLedgerEntries(entries);

      syncGeneration.current += 1;
      const generation = syncGeneration.current;

      if (entries.length === 0) {
        setSyncStates({});
        return;
      }

      const pendingStates: LedgerSyncStateMap = {};
      for (const entry of entries) {
        pendingStates[entry.appointmentCode] = { status: 'pending' };
      }
      setSyncStates(pendingStates);

      void mapWithConcurrency(entries, ACCOUNT_LEDGER_SYNC_CONCURRENCY, async (entry) => {
        const nextState = await syncLedgerEntry(tenantSlug, entry);
        if (syncGeneration.current === generation) {
          setSyncStates((previous) => ({ ...previous, [entry.appointmentCode]: nextState }));
        }
        return nextState;
      });
    },
    [tenantSlug]
  );

  useEffect(() => {
    let isActive = true;

    inspectCustomerSession(tenantSlug)
      .then((data) => {
        if (!isActive) {
          return;
        }
        if (data.status === 'authenticated') {
          setSessionState({ kind: 'authenticated', session: data.session });
          startLedgerSync(data.session.ledgerScope);
          return;
        }

        syncGeneration.current += 1;
        setLedgerEntries([]);
        setSyncStates({});
        setSessionState(
          data.status === 'expired' ? { kind: 'expired' } : { kind: 'unauthenticated' }
        );
      })
      .catch((error: unknown) => {
        if (!isActive) {
          return;
        }
        const message =
          error instanceof CustomerAuthApiError ? error.message : DEFAULT_SESSION_ERROR;
        setSessionState({ kind: 'failed', message });
      });

    return () => {
      isActive = false;
    };
  }, [tenantSlug, sessionReloadKey, startLedgerSync]);

  useEffect(
    () => () => {
      syncGeneration.current += 1;
    },
    []
  );

  const retryLedgerEntry = useCallback(
    async (entry: CustomerLedgerEntry) => {
      const generation = syncGeneration.current;
      setSyncStates((previous) => ({
        ...previous,
        [entry.appointmentCode]: { status: 'pending' },
      }));
      const nextState = await syncLedgerEntry(tenantSlug, entry);
      if (syncGeneration.current === generation) {
        setSyncStates((previous) => ({ ...previous, [entry.appointmentCode]: nextState }));
      }
    },
    [tenantSlug]
  );

  const handleVerified = useCallback(
    (session: CustomerSessionPublic) => {
      setLookupOverride(null);
      setSessionState({ kind: 'authenticated', session });
      startLedgerSync(session.ledgerScope);
    },
    [startLedgerSync]
  );

  async function handleClearDevice(): Promise<void> {
    setIsClearingDevice(true);
    setDeviceMessage(null);
    setDeviceError(null);

    try {
      await logoutCustomerSession({ clearAll: true });
      await queryClient.cancelQueries();
      queryClient.clear();
      syncGeneration.current += 1;
      clearAllCustomerLedger();
      resetEmailOtpCooldownStore();
      setLedgerEntries([]);
      setSyncStates({});
      setLookupOverride(null);
      setSessionState({ kind: 'unauthenticated' });
      setDeviceMessage(DEVICE_CLEAR_SUCCESS);
    } catch (error) {
      setDeviceError(error instanceof CustomerAuthApiError ? error.message : DEFAULT_CLEAR_ERROR);
    } finally {
      setIsClearingDevice(false);
    }
  }

  const isAuthenticated = sessionState.kind === 'authenticated';
  const autoExpandLookup = !isAuthenticated || ledgerEntries.length === 0;
  const lookupExpanded = lookupOverride ?? autoExpandLookup;

  return (
    <CustomerMainSurface className="min-h-screen bg-nt-customer-canvas px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-[640px] space-y-5">
        <CustomerPageHeader
          tenantName={tenantName}
          title="Tài khoản khách hàng"
          description="Quản lý lịch hẹn đã lưu trên thiết bị này."
        />

        {sessionState.kind === 'loading' ? (
          <StatusCard>Đang kiểm tra phiên đăng nhập...</StatusCard>
        ) : null}

        {sessionState.kind === 'failed' ? (
          <Alert variant="destructive" className="space-y-3">
            <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Không thể kiểm tra phiên đăng nhập</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>{sessionState.message}</p>
              <Button
                type="button"
                variant="secondary"
                size="default"
                onClick={() => {
                  setSessionState({ kind: 'loading' });
                  setSessionReloadKey((previous) => previous + 1);
                }}
              >
                <RefreshCw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Thử lại
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}

        {sessionState.kind === 'expired' ? (
          <SessionPrompt
            tenantSlug={tenantSlug}
            title="Phiên đã hết hạn"
            message="Phiên đã hết hạn. Xác minh email để xem lại lịch hẹn trên thiết bị này."
            onVerified={handleVerified}
          />
        ) : null}

        {sessionState.kind === 'unauthenticated' ? (
          <SessionPrompt
            tenantSlug={tenantSlug}
            title="Xác minh email"
            message="Xác minh email để xem lịch hẹn đã lưu trên thiết bị này."
            onVerified={handleVerified}
          />
        ) : null}

        {isAuthenticated ? (
          <section className="space-y-3" aria-labelledby={ledgerHeadingId}>
            <div className="space-y-1">
              <h2 id={ledgerHeadingId} className="text-base font-bold text-nt-ink">
                Lịch hẹn trên thiết bị này
              </h2>
              <p className="text-xs text-nt-ink-subtle">
                Danh sách này chỉ gồm lịch hẹn đã đặt trên thiết bị này, không phải toàn bộ lịch sử
                lịch hẹn.
              </p>
            </div>

            {ledgerEntries.length === 0 ? (
              <div className="space-y-3 rounded-nt-ticket border border-dashed border-nt-rule-strong bg-nt-customer-card px-4 py-5">
                <p className="text-sm text-nt-ink-muted">Chưa có lịch hẹn nào trên thiết bị này.</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href={`/${encodeURIComponent(tenantSlug)}/book`}
                    className={cn(
                      'inline-flex min-h-[48px] items-center justify-center rounded-nt-control bg-nt-tenant-brand px-4 py-2 text-sm font-semibold text-nt-tenant-brand-contrast transition-colors hover:bg-nt-tenant-brand/90',
                      focusRing()
                    )}
                  >
                    Đặt lịch hẹn
                  </Link>
                  <Link
                    href={`/${encodeURIComponent(tenantSlug)}`}
                    className={cn(
                      'inline-flex min-h-[44px] items-center justify-center rounded-nt-control border border-nt-rule-strong bg-nt-surface px-4 py-2 text-sm font-semibold text-nt-ink transition-colors hover:bg-nt-paper',
                      focusRing()
                    )}
                  >
                    Xem danh mục dịch vụ
                  </Link>
                </div>
              </div>
            ) : (
              <ul className="space-y-3">
                {ledgerEntries.map((entry) => (
                  <li key={`${entry.tenantCode}:${entry.appointmentCode}`}>
                    <AccountLedgerCard
                      tenantSlug={tenantSlug}
                      entry={entry}
                      state={syncStates[entry.appointmentCode] ?? { status: 'pending' }}
                      onRetry={() => {
                        void retryLedgerEntry(entry);
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <AccountLookupPanel
          tenantSlug={tenantSlug}
          expanded={lookupExpanded}
          onToggle={() => {
            setLookupOverride(!lookupExpanded);
          }}
        />

        <AccountDeviceClear
          isClearing={isClearingDevice}
          message={deviceMessage}
          errorMessage={deviceError}
          onClear={handleClearDevice}
        />
      </div>
    </CustomerMainSurface>
  );
}

interface SessionPromptProps {
  tenantSlug: string;
  title: string;
  message: string;
  onVerified: (session: CustomerSessionPublic) => void;
}

function SessionPrompt({ tenantSlug, title, message, onVerified }: SessionPromptProps) {
  const isExpired = title === 'Phiên đã hết hạn';
  return (
    <section className="space-y-3">
      {isExpired ? (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck
              className="h-5 w-5 shrink-0 text-nt-tenant-brand-ink"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <h2 className="text-base font-bold text-nt-ink">{title}</h2>
          </div>
          <p className="text-sm text-nt-ink-muted">{message}</p>
        </div>
      ) : null}
      <EmailOtpSheet
        open
        tenantCode={tenantSlug}
        purpose="account"
        presentation="inline"
        onVerified={onVerified}
      />
    </section>
  );
}

interface StatusCardProps {
  children: ReactNode;
}

function StatusCard({ children }: StatusCardProps) {
  return (
    <p
      role="status"
      aria-live="polite"
      className="rounded-nt-ticket border border-nt-rule bg-nt-customer-card px-4 py-4 text-sm text-nt-ink-muted"
    >
      {children}
    </p>
  );
}
