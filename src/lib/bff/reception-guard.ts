import 'server-only';

import type { NextResponse } from 'next/server';

import { buildBffErrorResponse } from '@/lib/bff/envelope';

import { MISSING_RECEPTION_POINT_MESSAGE } from '@/features/counter/counter-intake-copy';

export { MISSING_RECEPTION_POINT_MESSAGE };

/**
 * Plain Vietnamese error copy returned whenever a frontend Queue Ticket
 * issuance BFF route receives a missing, blank, or unresolved Reception Point
 * context (ISS-015).
 */

export type ReceptionPointIssuancePath =
  | 'POST /api/v1/public/check-in/appointment'
  | 'POST /api/v1/public/check-in/walk-in'
  | 'POST /api/v1/public/tickets';

export interface ReceptionPointGuardSuccess {
  ok: true;
  receptionQrToken: string;
}

export interface ReceptionPointGuardFailure {
  ok: false;
  response: NextResponse;
}

export type ReceptionPointGuardResult = ReceptionPointGuardSuccess | ReceptionPointGuardFailure;

export interface ReceptionPointSelectionGuardSuccess {
  ok: true;
  receptionPointId: string;
}

export type ReceptionPointSelectionGuardResult =
  ReceptionPointSelectionGuardSuccess | ReceptionPointGuardFailure;

export function enforceReceptionPointSelection(
  rawPointId: unknown
): ReceptionPointSelectionGuardResult {
  const receptionPointId = readNonEmptyString(rawPointId);
  if (!receptionPointId) {
    return {
      ok: false,
      response: buildBffErrorResponse(400, 'CHECKIN_004', MISSING_RECEPTION_POINT_MESSAGE),
    };
  }

  return {
    ok: true,
    receptionPointId,
  };
}

export interface ReceptionPointMissingTelemetry {
  event: 'reception_point_missing';
  path: ReceptionPointIssuancePath;
  tenantCode: string;
  ticketCode: string | null;
  missingFields: Array<'receptionPointId' | 'receptionPointName'>;
}

export type ReceptionPointTelemetryLogger = (entry: ReceptionPointMissingTelemetry) => void;

export interface AssertIssuedTicketReceptionPointOptions {
  path: ReceptionPointIssuancePath;
  tenantCode: string;
  logger?: ReceptionPointTelemetryLogger;
}

function defaultTelemetryLogger(entry: ReceptionPointMissingTelemetry): void {
  console.warn(JSON.stringify(entry));
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Shared pre-flight guard enforced on every frontend Queue Ticket issuance BFF
 * path (`appointment`, `walk-in`, and `tickets`). Rejects any missing,
 * whitespace-only, or unresolved `receptionQrToken` before any backend fetch
 * executes (ISS-015).
 */
export function enforceReceptionPointToken(rawToken: unknown): ReceptionPointGuardResult {
  const token = readNonEmptyString(rawToken);
  if (!token) {
    return {
      ok: false,
      response: buildBffErrorResponse(400, 'CHECKIN_004', MISSING_RECEPTION_POINT_MESSAGE),
    };
  }

  return {
    ok: true,
    receptionQrToken: token,
  };
}

/**
 * Post-issuance telemetry assertion checking that the backend returned both
 * `receptionPointId` and `receptionPointName` on the issued Queue Ticket.
 * Emits structured `reception_point_missing` telemetry when either is absent
 * without blocking or failing the user response (ISS-015).
 */
export function assertIssuedTicketReceptionPoint(
  ticket: unknown,
  options: AssertIssuedTicketReceptionPointOptions
): boolean {
  const record =
    typeof ticket === 'object' && ticket !== null ? (ticket as Record<string, unknown>) : null;
  const receptionPointId = record ? readNonEmptyString(record.receptionPointId) : null;
  const receptionPointName = record ? readNonEmptyString(record.receptionPointName) : null;

  const missingFields: Array<'receptionPointId' | 'receptionPointName'> = [];
  if (!receptionPointId) {
    missingFields.push('receptionPointId');
  }
  if (!receptionPointName) {
    missingFields.push('receptionPointName');
  }

  if (missingFields.length === 0) {
    return true;
  }

  const logger = options.logger ?? defaultTelemetryLogger;
  logger({
    event: 'reception_point_missing',
    path: options.path,
    tenantCode: options.tenantCode,
    ticketCode: record ? readNonEmptyString(record.ticketCode) : null,
    missingFields,
  });

  return false;
}
