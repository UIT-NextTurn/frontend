'use client';

import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ServiceDiscoveryScreen } from '@/features/discovery/service-discovery-screen';
import { normalizeWidgetOrigin } from '@/lib/widget/widget-origin';

import {
  createWidgetHandshakeId,
  parseWidgetSsoInitMessage,
  postWidgetHostMessage,
  resolveReadyTargetOrigins,
  WIDGET_PROTOCOL_VERSION,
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
  | { phase: 'blocked' }
  | { phase: 'error'; message: string; retryable: boolean };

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

const sessionProbeResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    active: z.literal(true),
    cookieActive: z.boolean(),
  }),
});

function subscribeNoop(): () => void {
  return () => undefined;
}

function getClientFrameContext(): string {
  return `${document.referrer}\n${window.location.origin}`;
}

function getServerFrameContext(): string {
  return '\n';
}

function isRetryableWidgetError(errorCode: string): boolean {
  return !NON_RETRYABLE_ERROR_CODES.has(errorCode);
}

/**
 * Interactive Widget entry shell mounted at `/<tenantSlug>/widget`.
 * Performs the `nextturn.widget.v1` `postMessage` SSO handshake, verifies cookie
 * continuity via `GET /api/widget/[tenantSlug]/session`, falls back cleanly to
 * the module-private closure when third-party cookies are blocked, and mounts
 * `TRK-03` Service discovery in `widget` presentation without web chrome.
 */
export function WidgetShell({
  tenantSlug,
  tenantName,
  allowedOrigins,
  configured,
}: WidgetShellProps) {
  const [state, setState] = useState<WidgetHandshakeState>({ phase: 'connecting' });
  const [handshakeAttempt, setHandshakeAttempt] = useState(0);
  const activeHandshakeIdRef = useRef<string | null>(null);
  const inFlightHandshakeRef = useRef<string | null>(null);

  const frameContext = useSyncExternalStore(
    subscribeNoop,
    getClientFrameContext,
    getServerFrameContext
  );

  const targetResolution = useMemo(() => {
    if (!configured || allowedOrigins.length === 0) {
      return { ok: false as const, reason: 'no_allowed_origins' as const };
    }
    const separatorIndex = frameContext.indexOf('\n');
    const referrer = separatorIndex >= 0 ? frameContext.slice(0, separatorIndex) : '';
    const selfOrigin = separatorIndex >= 0 ? frameContext.slice(separatorIndex + 1) : '';
    return resolveReadyTargetOrigins(referrer, selfOrigin, allowedOrigins);
  }, [allowedOrigins, configured, frameContext]);

  const handleRetryHandshake = useCallback(() => {
    clearWidgetClosureToken(tenantSlug);
    setState({ phase: 'connecting' });
    setHandshakeAttempt((attempt) => attempt + 1);
  }, [tenantSlug]);

  useEffect(() => {
    if (!targetResolution.ok) {
      return;
    }

    const handshakeId = createWidgetHandshakeId();
    activeHandshakeIdRef.current = handshakeId;
    inFlightHandshakeRef.current = null;

    let cancelled = false;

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
        postWidgetHostMessage(hostOrigin, {
          protocol: WIDGET_PROTOCOL_VERSION,
          type: 'NEXTTURN_WIDGET_AUTH_RESULT',
          handshakeId: currentHandshakeId,
          ok: false,
          sessionMode: null,
          errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
          retryable: true,
        });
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
        postWidgetHostMessage(hostOrigin, {
          protocol: WIDGET_PROTOCOL_VERSION,
          type: 'NEXTTURN_WIDGET_AUTH_RESULT',
          handshakeId: currentHandshakeId,
          ok: false,
          sessionMode: null,
          errorCode,
          retryable,
        });

        if (errorCode === 'WIDGET_ORIGIN_UNTRUSTED') {
          setState({ phase: 'blocked' });
          return;
        }

        setState({ phase: 'error', message, retryable });
        return;
      }

      const parsedSuccess = ssoSuccessResponseSchema.safeParse(rawJson);
      if (!parsedSuccess.success) {
        clearWidgetClosureToken(tenantSlug);
        postWidgetHostMessage(hostOrigin, {
          protocol: WIDGET_PROTOCOL_VERSION,
          type: 'NEXTTURN_WIDGET_AUTH_RESULT',
          handshakeId: currentHandshakeId,
          ok: false,
          sessionMode: null,
          errorCode: 'WIDGET_BACKEND_UNAVAILABLE',
          retryable: true,
        });
        setState({
          phase: 'error',
          message: DEFAULT_CONNECT_ERROR_COPY,
          retryable: true,
        });
        return;
      }

      setWidgetClosureToken(tenantSlug, parsedSuccess.data.data.ephemeralToken);

      let sessionMode: WidgetSessionMode = 'memory';
      try {
        const probeResponse = await fetch(`/api/widget/${encodeURIComponent(tenantSlug)}/session`, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
        if (probeResponse.ok) {
          const probeJson: unknown = await probeResponse.json();
          const parsedProbe = sessionProbeResponseSchema.safeParse(probeJson);
          if (parsedProbe.success && parsedProbe.data.data.cookieActive) {
            clearWidgetClosureToken(tenantSlug);
            sessionMode = 'cookie';
          }
        }
      } catch {
        sessionMode = 'memory';
      }

      if (cancelled) return;

      postWidgetHostMessage(hostOrigin, {
        protocol: WIDGET_PROTOCOL_VERSION,
        type: 'NEXTTURN_WIDGET_AUTH_RESULT',
        handshakeId: currentHandshakeId,
        ok: true,
        sessionMode,
        errorCode: null,
        retryable: false,
      });

      setState({ phase: 'authenticated', sessionMode });
    }

    function handleMessage(event: MessageEvent) {
      if (event.source !== null && event.source !== window.parent) {
        return;
      }

      const initMessage = parseWidgetSsoInitMessage(event.data);
      if (!initMessage) {
        return;
      }

      const normalizedOrigin = normalizeWidgetOrigin(event.origin);
      if (!normalizedOrigin || !allowedOrigins.includes(normalizedOrigin)) {
        clearWidgetClosureToken(tenantSlug);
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

      void completeSsoHandshake(normalizedOrigin, initMessage.payload, initMessage.handshakeId);
    }

    window.addEventListener('message', handleMessage);

    const readyPayload = {
      protocol: WIDGET_PROTOCOL_VERSION,
      type: 'NEXTTURN_WIDGET_READY' as const,
      tenantSlug,
      handshakeId,
      ts: Math.floor(Date.now() / 1000),
    };
    for (const targetOrigin of targetResolution.targetOrigins) {
      postWidgetHostMessage(targetOrigin, readyPayload);
    }

    return () => {
      cancelled = true;
      window.removeEventListener('message', handleMessage);
    };
  }, [allowedOrigins, handshakeAttempt, targetResolution, tenantSlug]);

  if (!targetResolution.ok || state.phase === 'blocked') {
    return (
      <main data-presentation="widget" className="bg-nt-customer-canvas px-3 py-4">
        <div className="mx-auto w-full max-w-[640px]">
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Không thể nhúng tiện ích đặt lịch</AlertTitle>
            <AlertDescription>{UNTRUSTED_ORIGIN_COPY}</AlertDescription>
          </Alert>
        </div>
      </main>
    );
  }

  if (state.phase === 'authenticated') {
    return (
      <ServiceDiscoveryScreen
        tenantSlug={tenantSlug}
        tenantName={tenantName}
        presentation="widget"
      />
    );
  }

  if (state.phase === 'error') {
    return (
      <main data-presentation="widget" className="bg-nt-customer-canvas px-3 py-4">
        <div className="mx-auto w-full max-w-[640px]">
          <Alert variant="destructive" className="space-y-3">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            <AlertTitle>Không thể kết nối phiên tài khoản</AlertTitle>
            <AlertDescription className="space-y-3">
              <p>{state.message}</p>
              {state.retryable ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="default"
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
  }

  return (
    <main data-presentation="widget" className="bg-nt-customer-canvas px-3 py-4">
      <div
        role="status"
        aria-live="polite"
        className="mx-auto w-full max-w-[640px] rounded-nt-pane border border-nt-rule bg-nt-customer-card px-4 py-5"
      >
        <p className="text-sm font-semibold text-nt-tenant-brand">{tenantName}</p>
        <p className="mt-1 text-sm text-nt-ink-muted">Đang kết nối phiên đặt lịch...</p>
      </div>
    </main>
  );
}
