import { z } from 'zod';

import type { CreatedAppointmentSummary } from '@/features/booking/booking.schema';
import { normalizeWidgetOrigin } from '@/lib/widget/widget-origin';

export const WIDGET_PROTOCOL_VERSION = 'nextturn.widget.v1' as const;

export type WidgetSessionMode = 'cookie' | 'memory';

export type WidgetReauthReason = 'session_expired' | 'cookie_missing';

export interface WidgetReadyMessage {
  protocol: typeof WIDGET_PROTOCOL_VERSION;
  type: 'NEXTTURN_WIDGET_READY';
  tenantSlug: string;
  handshakeId: string;
  ts: number;
}

export interface WidgetAuthResultMessage {
  protocol: typeof WIDGET_PROTOCOL_VERSION;
  type: 'NEXTTURN_WIDGET_AUTH_RESULT';
  handshakeId: string;
  ok: boolean;
  sessionMode: WidgetSessionMode | null;
  errorCode: string | null;
  retryable: boolean;
}

export interface WidgetReauthRequiredMessage {
  protocol: typeof WIDGET_PROTOCOL_VERSION;
  type: 'NEXTTURN_WIDGET_REAUTH_REQUIRED';
  reason: WidgetReauthReason;
  handshakeId: string;
}

export interface WidgetBookingCompletedMessage {
  protocol: typeof WIDGET_PROTOCOL_VERSION;
  type: 'NEXTTURN_WIDGET_BOOKING_COMPLETED';
  tenantSlug: string;
  appointmentCode: string;
  serviceName: string;
  workDate: string;
  slotStart: string;
  slotEnd: string;
  status: 'CONFIRMED';
}

export interface WidgetResizeMessage {
  protocol: typeof WIDGET_PROTOCOL_VERSION;
  type: 'NEXTTURN_WIDGET_RESIZE';
  height: number;
}

export type WidgetOutboundMessage =
  | WidgetReadyMessage
  | WidgetAuthResultMessage
  | WidgetReauthRequiredMessage
  | WidgetBookingCompletedMessage
  | WidgetResizeMessage;

/**
 * Projects a newly confirmed Appointment onto the strictly public
 * `NEXTTURN_WIDGET_BOOKING_COMPLETED` host event payload (never emitting
 * `appointmentId`, `qrToken`, phone, email, or masked contact fields).
 */
export function buildWidgetBookingCompletedMessage(
  tenantSlug: string,
  appointment: CreatedAppointmentSummary
): WidgetBookingCompletedMessage {
  return {
    protocol: WIDGET_PROTOCOL_VERSION,
    type: 'NEXTTURN_WIDGET_BOOKING_COMPLETED',
    tenantSlug,
    appointmentCode: appointment.appointmentCode,
    serviceName: appointment.serviceName,
    workDate: appointment.workDate,
    slotStart: appointment.slotStart,
    slotEnd: appointment.slotEnd,
    status: 'CONFIRMED',
  };
}

const widgetSsoInitMessageSchema = z.object({
  protocol: z.literal(WIDGET_PROTOCOL_VERSION),
  type: z.literal('NEXTTURN_WIDGET_SSO_INIT'),
  handshakeId: z.string().trim().min(1),
  payload: z.record(z.string(), z.unknown()),
});

export type WidgetSsoInitMessage = z.infer<typeof widgetSsoInitMessageSchema>;

const widgetLogoutMessageSchema = z.object({
  protocol: z.literal(WIDGET_PROTOCOL_VERSION),
  type: z.literal('NEXTTURN_WIDGET_LOGOUT'),
});

export type WidgetLogoutMessage = z.infer<typeof widgetLogoutMessageSchema>;

export type ReadyTargetResolution =
  | { ok: true; targetOrigins: string[] }
  | { ok: false; reason: 'untrusted_referrer' | 'no_allowed_origins' };

/**
 * Generates a fresh random handshake identifier for `nextturn.widget.v1`.
 */
export function createWidgetHandshakeId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  return `hs-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Normalizes an origin only when its exact normalized value is present in
 * `allowedOrigins`, accepting explicitly registered `http://localhost[:port]`
 * and `http://127.0.0.1[:port]` origins in production builds.
 */
export function resolveAllowedWidgetOrigin(
  rawOrigin: string,
  allowedOrigins: readonly string[]
): string | null {
  const standard = normalizeWidgetOrigin(rawOrigin);
  if (standard) {
    return allowedOrigins.includes(standard) ? standard : null;
  }

  const localhost = normalizeWidgetOrigin(rawOrigin, { allowLocalhostHttp: true });
  if (localhost && allowedOrigins.includes(localhost)) {
    return localhost;
  }

  return null;
}

/**
 * Resolves exact `postMessage` target origin(s) for `NEXTTURN_WIDGET_READY`
 * from `document.referrer` and Tenant `allowedOrigins` (never `"*"`).
 */
export function resolveReadyTargetOrigins(
  referrer: string,
  selfOrigin: string,
  allowedOrigins: readonly string[]
): ReadyTargetResolution {
  if (allowedOrigins.length === 0) {
    return { ok: false, reason: 'no_allowed_origins' };
  }

  const trimmedReferrer = referrer.trim();
  if (trimmedReferrer) {
    let refOrigin: string | null = null;
    try {
      refOrigin = normalizeWidgetOrigin(new URL(trimmedReferrer).origin, {
        allowLocalhostHttp: true,
      });
    } catch {
      refOrigin = null;
    }

    const normalizedSelf = normalizeWidgetOrigin(selfOrigin, { allowLocalhostHttp: true });
    if (!refOrigin) {
      return { ok: false, reason: 'untrusted_referrer' };
    }

    if (allowedOrigins.includes(refOrigin)) {
      return { ok: true, targetOrigins: [refOrigin] };
    }

    if (!normalizedSelf || refOrigin !== normalizedSelf) {
      return { ok: false, reason: 'untrusted_referrer' };
    }
  }

  return { ok: true, targetOrigins: [...allowedOrigins] };
}

/**
 * Parses an incoming `NEXTTURN_WIDGET_SSO_INIT` `postMessage` payload safely.
 */
export function parseWidgetSsoInitMessage(rawData: unknown): WidgetSsoInitMessage | null {
  const parsed = widgetSsoInitMessageSchema.safeParse(rawData);
  return parsed.success ? parsed.data : null;
}

/**
 * Parses an incoming `NEXTTURN_WIDGET_LOGOUT` `postMessage` payload safely.
 */
export function parseWidgetLogoutMessage(rawData: unknown): WidgetLogoutMessage | null {
  const parsed = widgetLogoutMessageSchema.safeParse(rawData);
  return parsed.success ? parsed.data : null;
}

/**
 * Posts a `nextturn.widget.v1` event to an explicit validated origin (never `"*"`).
 */
export function postWidgetHostMessage(
  targetOrigin: string,
  message: WidgetOutboundMessage,
  allowedOrigins: readonly string[]
): void {
  const normalizedTarget = resolveAllowedWidgetOrigin(targetOrigin, allowedOrigins);
  if (!normalizedTarget || typeof window === 'undefined' || !window.parent) {
    return;
  }

  window.parent.postMessage(message, normalizedTarget);
}
