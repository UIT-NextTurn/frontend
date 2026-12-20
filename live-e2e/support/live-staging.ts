import {
  LIVE_BACKEND_SSE_FIX_COMMIT,
  LIVE_STAGING_HOST,
  evaluateBackend5a9c615Probe,
  isLiveE2eEnabled,
  readBackendErrorCode,
  type LiveGateCheck,
} from '../../src/lib/acceptance/live-gates';
import {
  runLivePreflight,
  type LivePreflightResult,
} from '../../src/lib/acceptance/live-preflight';

const CAPABILITY_PROBE_TIMEOUT_MS = 8_000;

export function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, '');
}

export function getLiveBackendOrigin(): string {
  const override = process.env.NEXTTURN_LIVE_BACKEND_ORIGIN?.trim();
  return trimTrailingSlashes(override || `http://${LIVE_STAGING_HOST}:8080`);
}

export function getLiveAllowedOrigin(): string {
  return process.env.NEXTTURN_LIVE_ALLOWED_ORIGIN?.trim() || 'http://localhost:3000';
}

export function getLiveTenantCode(): string {
  return process.env.NEXTTURN_LIVE_TENANT_CODE?.trim() || 'shop-b';
}

export function getLiveTicketCode(): string {
  return process.env.NEXTTURN_LIVE_TICKET_CODE?.trim() ?? '';
}

export function getLiveTerminalTicketCode(): string {
  return process.env.NEXTTURN_LIVE_TERMINAL_TICKET_CODE?.trim() ?? '';
}

export function getLiveEmail(): string {
  return process.env.NEXTTURN_LIVE_EMAIL?.trim() ?? '';
}

export function getLiveOtpCode(): string {
  return process.env.NEXTTURN_LIVE_OTP_CODE?.trim() ?? '';
}

export function getLiveCustomerPhone(): string {
  return process.env.NEXTTURN_LIVE_CUSTOMER_PHONE?.trim() ?? '';
}

export function getLiveCustomerName(): string {
  return process.env.NEXTTURN_LIVE_CUSTOMER_NAME?.trim() || 'NextTurn Live Acceptance';
}

export function getLiveServiceId(): string {
  return process.env.NEXTTURN_LIVE_SERVICE_ID?.trim() ?? '';
}

let cachedPreflight: LivePreflightResult | null = null;

export function getLivePreflight(): LivePreflightResult {
  if (cachedPreflight === null) {
    cachedPreflight = runLivePreflight();
  }
  return cachedPreflight;
}

export interface LiveGateState {
  preflight: LivePreflightResult | null;
  backendCapability: LiveGateCheck | null;
}

let cachedBackendCapability: Promise<LiveGateCheck> | null = null;

/**
 * Probes whether the live backend has the `5a9c615` allowlisted-origin and
 * JSON-body `stream-session` fix without using any credentials or mutating
 * staging data. The invalid token is rejected before any session is created.
 */
export async function probeBackendCapability(
  backendOrigin: string = getLiveBackendOrigin(),
  allowedOrigin: string = getLiveAllowedOrigin()
): Promise<LiveGateCheck> {
  try {
    const response = await fetch(
      new URL('/api/v1/dashboard/overview/stream-session', backendOrigin),
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Origin: allowedOrigin,
          'Sec-Fetch-Site': 'cross-site',
        },
        body: JSON.stringify({ streamToken: 'invalid-live-capability-probe' }),
        signal: AbortSignal.timeout(CAPABILITY_PROBE_TIMEOUT_MS),
      }
    );

    let errorCode: string | null = null;
    try {
      const payload: unknown = await response.json();
      errorCode = readBackendErrorCode(payload);
    } catch {
      errorCode = null;
    }

    return evaluateBackend5a9c615Probe({ status: response.status, errorCode });
  } catch (error) {
    return evaluateBackend5a9c615Probe({
      status: null,
      transportError: error instanceof Error ? error.message : String(error),
    });
  }
}

export function getBackendCapabilityGate(): Promise<LiveGateCheck> {
  if (cachedBackendCapability === null) {
    cachedBackendCapability = probeBackendCapability();
  }
  return cachedBackendCapability;
}

/**
 * Collects the reachability and backend-commit gates only after live E2E was
 * explicitly opted into, so non-live runs never touch `nextturn-dev`.
 */
export async function getLiveGateState(): Promise<LiveGateState> {
  if (!isLiveE2eEnabled()) {
    return { preflight: null, backendCapability: null };
  }

  const preflight = getLivePreflight();
  if (!preflight.ok) {
    return { preflight, backendCapability: null };
  }

  return {
    preflight,
    backendCapability: await getBackendCapabilityGate(),
  };
}

export async function readJsonSafely(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

export async function fetchBackendJson(
  backendOrigin: string,
  path: string,
  init: RequestInit = {}
): Promise<{ response: Response; payload: unknown }> {
  const response = await fetch(new URL(path, backendOrigin), {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(CAPABILITY_PROBE_TIMEOUT_MS),
  });
  return { response, payload: await readJsonSafely(response) };
}

/** Diagnostic including the backend commit constant for logs and test reports. */
export function describeBackendCommitGate(gate: LiveGateCheck): string {
  return gate.ready
    ? `Backend ${LIVE_BACKEND_SSE_FIX_COMMIT} capability confirmed.`
    : (gate.reason ?? '');
}
