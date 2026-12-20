import type { LivePreflightResult } from './live-preflight';

export interface LiveGateCheck {
  ready: boolean;
  reason: string | null;
}

/** Environment flag that opts into live `nextturn-dev` staging Playwright specs. */
export const LIVE_E2E_OPT_IN_ENV = 'NEXTTURN_LIVE_E2E';

/** Live staging host probed by `brain/scratch/probe_nextturn_dev.py`. */
export const LIVE_STAGING_HOST = 'nextturn-dev.li-pomano.ts.net';

/** Backend commit that fixed JSON-body `POST .../stream-session` and origin validation. */
export const LIVE_BACKEND_SSE_FIX_COMMIT = '5a9c615';

/** Prefix emitted by the backend's offline Keycloak fallback customer tokens. */
export const MOCK_KEYCLOAK_TOKEN_PREFIX = 'mock-keycloak-';

export const LIVE_E2E_OPT_IN_REASON =
  'Live staging E2E is opt-in. Set NEXTTURN_LIVE_E2E=1 and run pnpm test:e2e:live; default pnpm test:e2e never touches nextturn-dev.li-pomano.ts.net.';

export const LIVE_PREFLIGHT_NOT_RUN_REASON =
  'Live staging preflight has not run. Run the probe_nextturn_dev.py reachability preflight before live specs.';

export const BACKEND_CAPABILITY_NOT_RUN_REASON = `Backend ${LIVE_BACKEND_SSE_FIX_COMMIT} capability probe has not run against ${LIVE_STAGING_HOST}:8080.`;

export const LIVE_TICKET_CODE_MISSING_REASON = `Set NEXTTURN_LIVE_TICKET_CODE to a live Queue Ticket code on ${LIVE_STAGING_HOST} before running the Public Queue Ticket SSE spec.`;

export const LIVE_TERMINAL_TICKET_CODE_MISSING_REASON = `Set NEXTTURN_LIVE_TERMINAL_TICKET_CODE to a COMPLETED or NO_SHOW Queue Ticket code on ${LIVE_STAGING_HOST} (or supply a terminal NEXTTURN_LIVE_TICKET_CODE) before running the terminal 204 closure spec.`;

export const LIVE_EMAIL_MISSING_REASON = `Set NEXTTURN_LIVE_EMAIL to a live test Customer email on ${LIVE_STAGING_HOST} before running the Customer Email OTP spec.`;

export const LIVE_OTP_CODE_MISSING_REASON = `Set NEXTTURN_LIVE_OTP_CODE to the 6-digit OTP from the operator-supplied Valkey key nextturn:otp:code:<email> or test inbox. Live Valkey passwords are never hardcoded or guessed.`;

export const LIVE_CUSTOMER_PHONE_MISSING_REASON =
  'Set NEXTTURN_LIVE_CUSTOMER_PHONE to a 10-digit test Customer phone number before running the live Appointment creation and reschedule spec.';

/** Reports whether the live staging Playwright profile was explicitly opted into. */
export function isLiveE2eEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env[LIVE_E2E_OPT_IN_ENV] === '1';
}

export function getLiveE2eOptInGate(
  env: Record<string, string | undefined> = process.env
): LiveGateCheck {
  return isLiveE2eEnabled(env)
    ? { ready: true, reason: null }
    : { ready: false, reason: LIVE_E2E_OPT_IN_REASON };
}

function readStringField(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const field = (value as Record<string, unknown>)[key];
  return typeof field === 'string' ? field : null;
}

function readEnvelopeData(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const data = (value as Record<string, unknown>).data;
  return typeof data === 'object' && data !== null && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null;
}

/**
 * Reads an error code from a backend envelope without throwing on unexpected shapes.
 */
export function readBackendErrorCode(payload: unknown): string | null {
  return readStringField(payload, 'errorCode');
}

/**
 * Detects the backend's offline Keycloak fallback tokens (`mock-keycloak-*`) in
 * a customer OTP verify response without returning the token itself.
 */
export function findMockKeycloakTokenPrefix(payload: unknown): string | null {
  const data = readEnvelopeData(payload);
  if (!data) {
    return null;
  }

  for (const field of ['accessToken', 'refreshToken', 'idToken'] as const) {
    const value = data[field];
    if (typeof value === 'string' && value.startsWith(MOCK_KEYCLOAK_TOKEN_PREFIX)) {
      return `${field}=${MOCK_KEYCLOAK_TOKEN_PREFIX}*`;
    }
  }

  return null;
}

/**
 * Evaluates the unauthenticated capability probe for backend `5a9c615`.
 * Before that commit, `DashboardStreamOriginValidator` rejects any
 * `Sec-Fetch-Site: cross-site` request with `403 SYS_009` even when its
 * `Origin` is allowlisted. At `5a9c615` the allowlisted origin passes the
 * validator and the unauthenticated JSON-body request reaches auth with
 * `401 SYS_008`.
 */
export function evaluateBackend5a9c615Probe(input: {
  status: number | null;
  errorCode?: string | null;
  transportError?: string | null;
}): LiveGateCheck {
  if (input.status === null || input.transportError) {
    const detail = input.transportError ?? 'no HTTP response';
    return {
      ready: false,
      reason: `Backend ${LIVE_STAGING_HOST}:8080 ${LIVE_BACKEND_SSE_FIX_COMMIT} capability probe failed: ${detail}. Confirm the backend is reachable and deployed at ${LIVE_BACKEND_SSE_FIX_COMMIT}.`,
    };
  }

  if (input.status === 401 && input.errorCode === 'SYS_008') {
    return { ready: true, reason: null };
  }

  if (input.status === 403 && input.errorCode === 'SYS_009') {
    return {
      ready: false,
      reason: `Backend ${LIVE_STAGING_HOST}:8080 is not deployed at ${LIVE_BACKEND_SSE_FIX_COMMIT}: the allowlisted-origin cross-site probe returned 403 SYS_009. Redeploy backend ${LIVE_BACKEND_SSE_FIX_COMMIT} for JSON-body POST .../stream-session and allowlisted-origin support.`,
    };
  }

  const errorSuffix = input.errorCode ? ` ${input.errorCode}` : '';
  return {
    ready: false,
    reason: `Backend ${LIVE_STAGING_HOST}:8080 did not confirm the ${LIVE_BACKEND_SSE_FIX_COMMIT} deployment: capability probe returned HTTP ${input.status}${errorSuffix}.`,
  };
}

/**
 * Evaluates the customer OTP verify response for the Keycloak service-account
 * gate (`mock-keycloak-*` tokens or a missing `userId`).
 */
export function evaluateCustomerVerifyGate(input: {
  payload: unknown;
  status: number;
}): LiveGateCheck {
  if (input.status !== 200) {
    const errorCode = readBackendErrorCode(input.payload);
    return {
      ready: false,
      reason: `Customer OTP verify returned HTTP ${input.status}${errorCode ? ` ${errorCode}` : ''}; refresh NEXTTURN_LIVE_OTP_CODE and verify the live customer test configuration.`,
    };
  }

  const mockToken = findMockKeycloakTokenPrefix(input.payload);
  if (mockToken) {
    return {
      ready: false,
      reason: `Backend Keycloak service-account fix has not landed on ${LIVE_STAGING_HOST}: /api/v1/auth/customer/otp/verify returned ${mockToken}. Live Customer OTP and Service Point-first booking spec skipped until real Keycloak token issuance is deployed.`,
    };
  }

  const data = readEnvelopeData(input.payload);
  const userId = data ? data.userId : null;
  const accessToken = data ? data.accessToken : null;
  if (typeof accessToken !== 'string' || accessToken.trim().length === 0) {
    return {
      ready: false,
      reason: `Backend ${LIVE_STAGING_HOST}:8080 returned no accessToken from /api/v1/auth/customer/otp/verify; live Customer booking spec skipped until the Keycloak token exchange succeeds.`,
    };
  }

  if (typeof userId !== 'string' || userId.trim().length === 0) {
    return {
      ready: false,
      reason: `Backend Keycloak service-account fix has not landed on ${LIVE_STAGING_HOST}: /api/v1/auth/customer/otp/verify returned no userId. Live Customer booking spec skipped until the token carries a central user identity.`,
    };
  }

  return { ready: true, reason: null };
}

export interface LiveGateEnvironmentInput {
  env?: Record<string, string | undefined>;
  preflight: LivePreflightResult | null;
  backendCapability: LiveGateCheck | null;
}

function collectReachabilityBlockers(input: LiveGateEnvironmentInput): string[] {
  const blockers: string[] = [];

  if (!input.preflight) {
    blockers.push(LIVE_PREFLIGHT_NOT_RUN_REASON);
    return blockers;
  }

  if (!input.preflight.ok) {
    blockers.push(...input.preflight.blockers);
    return blockers;
  }

  if (!input.backendCapability) {
    blockers.push(BACKEND_CAPABILITY_NOT_RUN_REASON);
  } else if (!input.backendCapability.ready && input.backendCapability.reason) {
    blockers.push(input.backendCapability.reason);
  }

  return blockers;
}

export interface PublicTicketGateInput extends LiveGateEnvironmentInput {
  ticketCode: string;
}

/** Returns every reason the live Public Queue Ticket SSE spec must skip. */
export function evaluatePublicTicketGateReasons(input: PublicTicketGateInput): string[] {
  const optIn = getLiveE2eOptInGate(input.env);
  if (!optIn.ready && optIn.reason) {
    return [optIn.reason];
  }

  const reasons = collectReachabilityBlockers(input);
  if (!input.ticketCode.trim()) {
    reasons.push(LIVE_TICKET_CODE_MISSING_REASON);
  }
  return reasons;
}

export interface CustomerOtpIssueGateInput extends LiveGateEnvironmentInput {
  email: string;
}

/** Returns every reason the live Customer Email OTP issuance spec must skip. */
export function evaluateCustomerOtpIssueGateReasons(input: CustomerOtpIssueGateInput): string[] {
  const optIn = getLiveE2eOptInGate(input.env);
  if (!optIn.ready && optIn.reason) {
    return [optIn.reason];
  }

  const reasons = collectReachabilityBlockers(input);
  if (!input.email.trim()) {
    reasons.push(LIVE_EMAIL_MISSING_REASON);
  }
  return reasons;
}

export interface CustomerBookingGateInput extends CustomerOtpIssueGateInput {
  otpCode: string;
  customerPhone: string;
}

/** Returns every reason the live Customer OTP booking and reschedule spec must skip. */
export function evaluateCustomerBookingGateReasons(input: CustomerBookingGateInput): string[] {
  const optIn = getLiveE2eOptInGate(input.env);
  if (!optIn.ready && optIn.reason) {
    return [optIn.reason];
  }

  const reasons = collectReachabilityBlockers(input);
  if (!input.email.trim()) {
    reasons.push(LIVE_EMAIL_MISSING_REASON);
  }
  if (!input.otpCode.trim()) {
    reasons.push(LIVE_OTP_CODE_MISSING_REASON);
  }
  if (!/^\d{10}$/.test(input.customerPhone.trim())) {
    reasons.push(LIVE_CUSTOMER_PHONE_MISSING_REASON);
  }
  return reasons;
}

/** Builds the explicit skip reason when Time Slots omit the provider-aware contract. */
export function buildMissingServicePointContractReason(): string {
  return `Backend provider-aware Time Slot contract has not landed on ${LIVE_STAGING_HOST}: Time Slots omit availableServicePointIds[]. Live Service Point-first Appointment creation and reschedule spec skipped until the additive backend contract ships.`;
}
