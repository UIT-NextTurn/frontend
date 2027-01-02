'use client';

import { useQueryClient } from '@tanstack/react-query';
import { TriangleExclamationPoint, Mail, RefreshCw } from 'lucide-react';
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { z } from 'zod';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { PortalContainerProvider } from '@/components/ui/portal-container-context';
import { AppointmentConfirmationExperience } from '@/features/appointments/appointment-confirmation-experience';
import {
  AppointmentBookingScreen,
  type BookingCompletionResult,
} from '@/features/booking/appointment-booking-screen';
import { verifyDelegatedBookingOtp } from '@/features/booking/booking-client';
import { verifyCustomerOtp } from '@/features/customer-auth/customer-otp-client';
import type { CustomerSessionPublic } from '@/features/customer-auth/customer-otp.schema';
import { EmailOtpSheet } from '@/features/customer-auth/email-otp-sheet';
import { ServiceDiscoveryScreen } from '@/features/discovery/service-discovery-screen';

import {
  logoutWidgetSession,
  probeWidgetSessionCookie,
  subscribeWidgetSessionExpired,
} from './widget-bff-client';
import {
  buildWidgetBookingCompletedMessage,
  createWidgetHandshakeId,
  parseWidgetLogoutMessage,
  parseWidgetSsoInitMessage,
  postWidgetHostMessage,
  resolveAllowedWidgetOrigin,
  resolveReadyTargetOrigins,
  WIDGET_PROTOCOL_VERSION,
  type WidgetOutboundMessage,
  type WidgetReauthReason,
  type WidgetSessionMode,
} from './widget-protocol';
import { clearWidgetClosureToken, setWidgetClosureToken } from './widget-session-closure';

export interface WidgetShellProps {
  tenantSlug: string;
  tenantName: string;
  allowedOrigins: string[];
  configured: boolean;
}

type WidgetHandshakeState =
  | { phase: 'connecting' }
  | { phase: 'authenticated'; sessionMode: WidgetSessionMode }
  | { phase: 'timeout' }
  | { phase: 'logged_out' }
  | { phase: 'blocked' }
  | { phase: 'error'; message: string; retryable: boolean };

type WidgetViewState =
  | { kind: 'discovery' }
  | { kind: 'booking'; serviceId: string }
  | { kind: 'confirmation'; appointmentCode: string };

const WIDGET_READY_RETRY_MS = 2500;
const WIDGET_HANDSHAKE_TIMEOUT_MS = 8000;

const UNTRUSTED_ORIGIN_COPY =
  'Trang này chưa được cấp phép nhúng tiện ích đặt lịch. Vui lòng liên hệ cơ sở để kiểm tra tên miền tích hợp.';
const DEFAULT_CONNECT_ERROR_COPY =
  'Không thể kết nối phiên tài khoản lúc này. Vui lòng thử lại sau.';

const NON_RETRYABLE_ERROR_CODES = new Set([
  'WIDGET_ORIGIN_UNTRUSTED',
  'WIDGET_KEY_INVALID',
  'WIDGET_TENANT_INACTIVE',
  'WIDGET_USER_BLOCKED',
  'WIDGET_VALIDATION_FAILED',
]);

const ssoSuccessResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    ephemeralToken: z.string().min(1),
  }),
});

const ssoErrorResponseSchema = z.object({
  success: z.literal(false).optional(),
  errorCode: z.string().optional(),
  message: z.string().optional(),
});

function subscribeNoop(): () => void {
  return () => undefined;
}

function getClientFrameContext(): string {
  return `${document.referrer}\n${window.location.origin}`;
}

function getServerFrameContext(): string {
  return '';
}

function isRetryableWidgetError(errorCode: string): boolean {
  return !NON_RETRYABLE_ERROR_CODES.has(errorCode);
}

function resolveSingleTargetOrigin(
  verifiedHostOrigin: string | null,
  targetResolution:
    ReturnType<typeof resolveReadyTargetOrigins> | { ok: false; reason: 'hydrating' }
): string | null {
  if (verifiedHostOrigin) {
    return verifiedHostOrigin;
  }
  return targetResolution.ok && targetResolution.targetOrigins.length === 1
    ? targetResolution.targetOrigins[0]
    : null;
}

/**
 * Interactive Widget entry shell mounted at `/<tenantSlug>/widget`.
 * Performs the `nextturn.widget.v1` `postMessage` SSO handshake with `2500 ms`
 * retry and `8000 ms` timeout timers, verifies cookie continuity via
 * `GET /api/widget/[tenantSlug]/session`, falls back strictly to the
 * module-private closure when third-party cookies are blocked, handles host
 * logout and `401 WIDGET_SESSION_EXPIRED` silent re-handshake, and mounts
 * `TRK-03` Service discovery in `widget` presentation without web chrome.
 */
export function WidgetShell({
  tenantSlug,
  tenantName,
  allowedOrigins,
  configured,
}: WidgetShellProps) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<WidgetHandshakeState>({ phase: 'connecting' });
  const [showOtpFallback, setShowOtpFallback] = useState(false);
  const [otpFallbackSession, setOtpFallbackSession] = useState<CustomerSessionPublic | null>(null);
  const [viewState, setViewState] = useState<WidgetViewState>({ kind: 'discovery' });
  const [handshakeAttempt, setHandshakeAttempt] = useState(0);
  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastPostedHeightRef = useRef<number | null>(null);
  const activeHandshakeIdRef = useRef<string | null>(null);
  const inFlightHandshakeRef = useRef<string | null>(null);
  const verifiedHostOriginRef = useRef<string | null>(null);
  const pendingReauthReasonRef = useRef<WidgetReauthReason | null>(null);
  const phaseRef = useRef<WidgetHandshakeState['phase']>('connecting');
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    phaseRef.current = state.phase;
  }, [state.phase]);

  const frameContext = useSyncExternalStore(
    subscribeNoop,
    getClientFrameContext,
    getServerFrameContext
  );

  const targetResolution = useMemo(() => {
    if (!configured || allowedOrigins.length === 0) {
      return { ok: false as const, reason: 'no_allowed_origins' as const };
    }
    if (frameContext === '') {
      return { ok: false as const, reason: 'hydrating' as const };
    }
    const separatorIndex = frameContext.indexOf('\n');
    const referrer = separatorIndex >= 0 ? frameContext.slice(0, separatorIndex) : '';
    const selfOrigin = separatorIndex >= 0 ? frameContext.slice(separatorIndex + 1) : '';
    return resolveReadyTargetOrigins(referrer, selfOrigin, allowedOrigins);
  }, [allowedOrigins, configured, frameContext]);

  const clearHandshakeTimers = useCallback(() => {
    if (retryTimerRef.current !== null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (timeoutTimerRef.current !== null) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
  }, []);

  const handleRetryHandshake = useCallback(() => {
    clearHandshakeTimers();
    clearWidgetClosureToken(tenantSlug);
    verifiedHostOriginRef.current = null;
    pendingReauthReasonRef.current = null;
    setOtpFallbackSession(null);
    setViewState({ kind: 'discovery' });
    setShowOtpFallback(false);
    setState({ phase: 'connecting' });
    setHandshakeAttempt((attempt) => attempt + 1);
  }, [clearHandshakeTimers, tenantSlug]);

  const handleReturnToDiscovery = useCallback(() => {
    setViewState({ kind: 'discovery' });
  }, []);

  const handleOtpFallbackVerified = useCallback(
    (verifiedSession: CustomerSessionPublic) => {
      clearHandshakeTimers();
      activeHandshakeIdRef.current = null;
      inFlightHandshakeRef.current = null;
      setShowOtpFallback(false);
      setOtpFallbackSession(verifiedSession);
      setState({ phase: 'authenticated', sessionMode: 'cookie' });
    },
    [clearHandshakeTimers]
  );

  const handleBookingCompleted = useCallback(
    (result: BookingCompletionResult) => {
      const targetOrigin = resolveSingleTargetOrigin(
        verifiedHostOriginRef.current,
        targetResolution
      );
      if (targetOrigin) {
        postWidgetHostMessage(
          targetOrigin,
          buildWidgetBookingCompletedMessage(tenantSlug, result.appointment),
          allowedOrigins
        );
      }

      setViewState({
        kind: 'confirmation',
        appointmentCode: result.appointment.appointmentCode,
      });
    },
    [allowedOrigins, targetResolution, tenantSlug]
  );

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }

    const element = containerRef.current;
    if (!element) {
      return undefined;
    }

    const resizeTarget = resolveSingleTargetOrigin(verifiedHostOriginRef.current, targetResolution);
    if (!resizeTarget) {
      return undefined;
    }

    const observer = new ResizeObserver((entries) => {
      const measured = Math.ceil(entries[0]?.contentRect.height ?? element.scrollHeight);
      if (measured > 0 && measured !== lastPostedHeightRef.current) {
        lastPostedHeightRef.current = measured;
        postWidgetHostMessage(
          resizeTarget,
          {
            protocol: WIDGET_PROTOCOL_VERSION,
            type: 'NEXTTURN_WIDGET_RESIZE',
            height: measured,
          },
          allowedOrigins
        );
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [allowedOrigins, state.phase, targetResolution]);

  useEffect(() => {
    return subscribeWidgetSessionExpired(tenantSlug, (reason) => {
      if (phaseRef.current !== 'authenticated') {
        return;
      }
      pendingReauthReasonRef.current = reason;
      setShowOtpFallback(false);
      setState({ phase: 'connecting' });
      setHandshakeAttempt((attempt) => attempt + 1);
    });
  }, [tenantSlug]);

  useEffect(() => {
    if (!targetResolution.ok) {
      return;
    }

    const resolvedTargets = targetResolution.targetOrigins;
    const handshakeId = createWidgetHandshakeId();
    activeHandshakeIdRef.current = handshakeId;
    inFlightHandshakeRef.current = null;

    let cancelled = false;

    function postToHostTargets(message: WidgetOutboundMessage) {
      const verifiedOrigin = verifiedHostOriginRef.current;
      if (verifiedOrigin) {
        postWidgetHostMessage(verifiedOrigin, message, allowedOrigins);
        return;
      }
      for (const targetOrigin of resolvedTargets) {
        postWidgetHostMessage(targetOrigin, message, allowedOrigins);
      }
    }

    async function completeSsoHandshake(
      hostOrigin: string,
      payload: Record<string, unknown>,
      currentHandshakeId: string
    ) {
      let ssoResponse: Response;
      try {
        ssoResponse = await fetch(`/api/widget/${encodeURIComponent(tenantSlug)}/sso`, {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            hostOrigin,
            payload,
          }),
        });
      } catch {
        if (cancelled) return;
        postWidgetHostMessage(
          hostOrigin,
          {
            protocol: WIDGET_PROTOCOL_VERSION,
            type: 'NEXTTURN_WIDGET_AUTH_RESULT',
            handshakeId: currentHandshakeId,
            ok: false,
            sessionMode: null,
            errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
            retryable: true,
          },
          allowedOrigins
        );
        setState({
          phase: 'error',
          message: DEFAULT_CONNECT_ERROR_COPY,
          retryable: true,
        });
        return;
      }

      let rawJson: unknown = null;
      try {
        rawJson = await ssoResponse.json();
      } catch {
        rawJson = null;
      }

      if (cancelled) return;

      if (!ssoResponse.ok) {
        const parsedError = ssoErrorResponseSchema.safeParse(rawJson);
        const errorCode = parsedError.success
          ? (parsedError.data.errorCode ?? 'WIDGET_BACKEND_UNAVAILABLE')
          : 'WIDGET_BACKEND_UNAVAILABLE';
        const message = parsedError.success
          ? (parsedError.data.message ?? DEFAULT_CONNECT_ERROR_COPY)
          : DEFAULT_CONNECT_ERROR_COPY;
        const retryable = isRetryableWidgetError(errorCode);

        clearWidgetClosureToken(tenantSlug);
        postWidgetHostMessage(
          hostOrigin,
          {
            protocol: WIDGET_PROTOCOL_VERSION,
            type: 'NEXTTURN_WIDGET_AUTH_RESULT',
            handshakeId: currentHandshakeId,
            ok: false,
            sessionMode: null,
            errorCode,
            retryable,
          },
          allowedOrigins
        );

        if (errorCode === 'WIDGET_ORIGIN_UNTRUSTED') {
          verifiedHostOriginRef.current = null;
          setShowOtpFallback(false);
          setState({ phase: 'blocked' });
          return;
        }

        setState({ phase: 'error', message, retryable });
        return;
      }

      const parsedSuccess = ssoSuccessResponseSchema.safeParse(rawJson);
      if (!parsedSuccess.success) {
        clearWidgetClosureToken(tenantSlug);
        postWidgetHostMessage(
          hostOrigin,
          {
            protocol: WIDGET_PROTOCOL_VERSION,
            type: 'NEXTTURN_WIDGET_AUTH_RESULT',
            handshakeId: currentHandshakeId,
            ok: false,
            sessionMode: null,
            errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
            retryable: true,
          },
          allowedOrigins
        );
        setState({
          phase: 'error',
          message: DEFAULT_CONNECT_ERROR_COPY,
          retryable: true,
        });
        return;
      }

      setWidgetClosureToken(tenantSlug, parsedSuccess.data.data.ephemeralToken);

      // Probe cookie continuity strictly without X-NextTurn-Widget-Session.
      const sessionMode: WidgetSessionMode = await probeWidgetSessionCookie(tenantSlug, hostOrigin);

      if (cancelled) return;

      postWidgetHostMessage(
        hostOrigin,
        {
          protocol: WIDGET_PROTOCOL_VERSION,
          type: 'NEXTTURN_WIDGET_AUTH_RESULT',
          handshakeId: currentHandshakeId,
          ok: true,
          sessionMode,
          errorCode: null,
          retryable: false,
        },
        allowedOrigins
      );

      setShowOtpFallback(false);
      setOtpFallbackSession(null);
      setState({ phase: 'authenticated', sessionMode });
    }

    function handleMessage(event: MessageEvent) {
      if (event.source !== null && event.source !== window.parent) {
        return;
      }

      const logoutMessage = parseWidgetLogoutMessage(event.data);
      if (logoutMessage) {
        const normalizedOrigin = resolveAllowedWidgetOrigin(event.origin, allowedOrigins);
        const verifiedOrigin = verifiedHostOriginRef.current;
        if (!normalizedOrigin || (verifiedOrigin !== null && normalizedOrigin !== verifiedOrigin)) {
          return;
        }

        clearHandshakeTimers();
        activeHandshakeIdRef.current = null;
        inFlightHandshakeRef.current = null;
        verifiedHostOriginRef.current = null;
        pendingReauthReasonRef.current = null;
        setShowOtpFallback(false);
        setOtpFallbackSession(null);
        setViewState({ kind: 'discovery' });
        void queryClient.cancelQueries();
        queryClient.clear();
        void logoutWidgetSession(tenantSlug).finally(() => {
          queryClient.clear();
        });
        setState({ phase: 'logged_out' });
        return;
      }

      const initMessage = parseWidgetSsoInitMessage(event.data);
      if (!initMessage) {
        return;
      }

      const normalizedOrigin = resolveAllowedWidgetOrigin(event.origin, allowedOrigins);
      if (!normalizedOrigin) {
        clearHandshakeTimers();
        clearWidgetClosureToken(tenantSlug);
        verifiedHostOriginRef.current = null;
        setShowOtpFallback(false);
        setState({ phase: 'blocked' });
        return;
      }

      if (initMessage.handshakeId !== activeHandshakeIdRef.current) {
        return;
      }

      if (inFlightHandshakeRef.current === initMessage.handshakeId) {
        return;
      }

      inFlightHandshakeRef.current = initMessage.handshakeId;
      verifiedHostOriginRef.current = normalizedOrigin;
      clearHandshakeTimers();

      void completeSsoHandshake(normalizedOrigin, initMessage.payload, initMessage.handshakeId);
    }

    window.addEventListener('message', handleMessage);

    const reauthReason = pendingReauthReasonRef.current;
    pendingReauthReasonRef.current = null;

    if (reauthReason) {
      postToHostTargets({
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED',
        reason: reauthReason,
        handshakeId,
      });
    } else {
      postToHostTargets({
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_READY',
        tenantSlug,
        handshakeId,
        ts: Math.floor(Date.now() / 1000),
      });
    }

    retryTimerRef.current = setTimeout(() => {
      if (
        cancelled ||
        activeHandshakeIdRef.current !== handshakeId ||
        inFlightHandshakeRef.current !== null
      ) {
        return;
      }
      postToHostTargets({
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_READY',
        tenantSlug,
        handshakeId,
        ts: Math.floor(Date.now() / 1000),
      });
    }, WIDGET_READY_RETRY_MS);

    timeoutTimerRef.current = setTimeout(() => {
      if (
        cancelled ||
        phaseRef.current === 'authenticated' ||
        activeHandshakeIdRef.current !== handshakeId ||
        inFlightHandshakeRef.current !== null
      ) {
        return;
      }
      activeHandshakeIdRef.current = null;
      retryTimerRef.current = null;
      timeoutTimerRef.current = null;

      postToHostTargets({
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_AUTH_RESULT',
        handshakeId,
        ok: false,
        sessionMode: null,
        errorCode: 'WIDGET_HANDSHAKE_TIMEOUT',
        retryable: true,
      });
      setState({ phase: 'timeout' });
    }, WIDGET_HANDSHAKE_TIMEOUT_MS);

    return () => {
      cancelled = true;
      clearHandshakeTimers();
      window.removeEventListener('message', handleMessage);
    };
  }, [
    allowedOrigins,
    clearHandshakeTimers,
    handshakeAttempt,
    queryClient,
    targetResolution,
    tenantSlug,
  ]);

  let content: ReactNode;

  if (
    (!targetResolution.ok && targetResolution.reason !== 'hydrating') ||
    state.phase === 'blocked'
  ) {
    content = (
      <main data-presentation="widget" className="bg-nt-customer-canvas px-3 py-4">
        <div className="mx-auto w-full max-w-[640px]">
          <Card className="border-nt-crimson-border bg-nt-customer-card p-5">
            <Alert variant="destructive">
              <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
              <AlertTitle as="h1">Không thể nhúng tiện ích đặt lịch</AlertTitle>
              <AlertDescription>{UNTRUSTED_ORIGIN_COPY}</AlertDescription>
            </Alert>
          </Card>
        </div>
      </main>
    );
  } else if (!targetResolution.ok) {
    content = (
      <main data-presentation="widget" className="bg-nt-customer-canvas px-3 py-4">
        <div
          role="status"
          aria-live="polite"
          className="mx-auto w-full max-w-[640px] rounded-nt-pane border border-nt-rule bg-nt-customer-card px-4 py-5"
        >
          <h1 className="text-sm font-semibold text-nt-tenant-brand-ink">{tenantName}</h1>
          <p className="mt-1 text-sm text-nt-ink-muted">Đang kết nối phiên đặt lịch...</p>
        </div>
      </main>
    );
  } else if (state.phase === 'logged_out') {
    content = (
      <main data-presentation="widget" className="bg-nt-customer-canvas px-3 py-4">
        <div className="mx-auto w-full max-w-[640px]">
          <Card className="space-y-4 border-nt-rule bg-nt-customer-card p-5">
            <Alert>
              <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
              <AlertTitle as="h1">Đã đăng xuất phiên đặt lịch</AlertTitle>
              <AlertDescription>Phiên tài khoản từ trang chủ đã được đăng xuất.</AlertDescription>
            </Alert>
            <Button
              type="button"
              variant="secondary"
              size="default"
              className="min-h-[44px]"
              onClick={handleRetryHandshake}
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Thử kết nối lại
            </Button>
          </Card>
        </div>
      </main>
    );
  } else if (state.phase === 'error') {
    content = (
      <main data-presentation="widget" className="bg-nt-customer-canvas px-3 py-4">
        <div className="mx-auto w-full max-w-[640px]">
          <Alert variant="destructive" className="space-y-3">
            <TriangleExclamationPoint className="h-4 w-4" aria-hidden="true" />
            <AlertTitle as="h1">Không thể kết nối phiên tài khoản</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>{state.message}</p>
              {state.retryable ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="default"
                  className="min-h-[44px]"
                  onClick={handleRetryHandshake}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Thử kết nối lại
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        </div>
      </main>
    );
  } else if (viewState.kind === 'confirmation') {
    content = (
      <AppointmentConfirmationExperience
        tenantSlug={tenantSlug}
        appointmentCode={viewState.appointmentCode}
        tenantName={tenantName}
        presentation="widget"
        showCreatedBanner={true}
        onBookAnother={handleReturnToDiscovery}
        onViewServices={handleReturnToDiscovery}
      />
    );
  } else if (viewState.kind === 'booking') {
    content = (
      <AppointmentBookingScreen
        tenantSlug={tenantSlug}
        tenantName={tenantName}
        initialServiceId={viewState.serviceId}
        presentation="widget"
        initialSelfSession={otpFallbackSession}
        onVerifyDelegatedOtp={(payload) => {
          const fallbackWidgetOrigin =
            resolveSingleTargetOrigin(verifiedHostOriginRef.current, targetResolution) ?? undefined;
          return verifyDelegatedBookingOtp(payload, {
            widgetHostOrigin: fallbackWidgetOrigin,
          });
        }}
        onBookingCompleted={handleBookingCompleted}
      />
    );
  } else {
    const showEmailOtpPrompt = state.phase !== 'authenticated';
    content = (
      <>
        {showEmailOtpPrompt ? (
          <div className="bg-nt-customer-canvas px-3 pt-4">
            <div className="mx-auto w-full max-w-[640px] space-y-4">
              <Card className="border-nt-rule bg-nt-customer-card p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-nt-ink">Bạn có thể xem dịch vụ ngay</p>
                    <p className="text-xs leading-[1.45] text-nt-ink-muted">
                      Xác thực bằng email khi sẵn sàng giữ chỗ và xác nhận lịch hẹn.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="default"
                    className="min-h-[44px] shrink-0"
                    onClick={() => setShowOtpFallback(true)}
                  >
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    Xác thực bằng email
                  </Button>
                </div>
              </Card>

              {showOtpFallback ? (
                <EmailOtpSheet
                  open={true}
                  tenantCode={tenantSlug}
                  purpose="session"
                  presentation="inline"
                  onClose={() => setShowOtpFallback(false)}
                  onVerifyOtp={(payload) => {
                    const fallbackWidgetOrigin =
                      resolveSingleTargetOrigin(verifiedHostOriginRef.current, targetResolution) ??
                      (targetResolution.ok ? targetResolution.targetOrigins[0] : null) ??
                      undefined;
                    return verifyCustomerOtp(
                      payload,
                      fallbackWidgetOrigin ? { widgetHostOrigin: fallbackWidgetOrigin } : undefined
                    );
                  }}
                  onVerified={handleOtpFallbackVerified}
                />
              ) : null}
            </div>
          </div>
        ) : null}
        <ServiceDiscoveryScreen
          tenantSlug={tenantSlug}
          tenantName={tenantName}
          presentation="widget"
          onSelectService={(service) => setViewState({ kind: 'booking', serviceId: service.id })}
        />
      </>
    );
  }

  return (
    <div data-presentation="widget" data-tenant-theme="customer">
      <PortalContainerProvider container={portalContainer}>
        <div ref={containerRef}>{content}</div>
      </PortalContainerProvider>
      <div data-customer-portal-root="" ref={setPortalContainer} />
    </div>
  );
}
