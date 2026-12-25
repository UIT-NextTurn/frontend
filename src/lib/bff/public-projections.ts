import 'server-only';

import { readLobbyDisplay, type LobbyDisplay, type LobbyTicket } from '@/lib/sse/lobby';
import { isRecord, readBoolean, readNumber, readString } from '@/lib/sse/projection';
import { isPublicTicketStatus, type PublicTicketStatus } from '@/lib/sse/public-ticket';

export type PublicCustomerType = 'APPOINTMENT' | 'WALK_IN';

/**
 * Strictly allowlisted Public Queue Ticket projection returned by BFF routes
 * (`GET /api/public/tickets/[ticketCode]`, `GET /api/public/[tenantSlug]/tickets/recover`,
 * and check-in issuance endpoints). Never includes `customerName`,
 * `customerPhone`, `providerId`, `providerName`, `counterStaffId`, or
 * `counterStaffName` (ISS-010 §C8).
 */
export interface ProjectedPublicTicket {
  ticketCode: string;
  sequenceNumber: number | null;
  workDate: string | null;
  serviceId: string | null;
  serviceCode: string | null;
  serviceName: string | null;
  serviceStandardDuration: number | null;
  appointmentCode: string | null;
  receptionPointId: string | null;
  receptionPointName: string | null;
  counterLabel: string | null;
  recallCount: number | null;
  version: number | null;
  autoCompleted: boolean | null;
  actualDuration: number | null;
  customerType: PublicCustomerType | null;
  status: PublicTicketStatus;
  currentServingNumber: string | null;
  queuePosition: number | null;
  peopleAheadCount: number | null;
  estimatedWaitMinutes: number | null;
  approachingTurnAlert: boolean | null;
  feedbackToken: string | null;
  feedbackExpiresAt: string | null;
  ticketAccessToken?: string | null;
  issuedAt: string | null;
  calledAt: string | null;
  servedAt: string | null;
  completedAt: string | null;
}

export type ProjectedLobbyDisplay = LobbyDisplay;
export type ProjectedLobbyTicket = LobbyTicket;

function readCustomerType(value: unknown): PublicCustomerType | null {
  return value === 'APPOINTMENT' || value === 'WALK_IN' ? value : null;
}

/**
 * Projects a raw backend `LobbyDisplayResponse` onto the strict Lobby Display
 * allowlist, dropping `customerName`, `customerPhone`, `providerId`,
 * `providerName`, `counterStaffId`, `counterStaffName`, and any unapproved
 * fields.
 */
export function projectLobbyDisplayResponse(raw: unknown): ProjectedLobbyDisplay | null {
  return readLobbyDisplay(raw);
}

/**
 * Projects a raw backend `TicketResponse` onto the strict Public Queue Ticket
 * allowlist, stripping all customer and staff PII while preserving transient
 * `feedbackToken` for one-time CTA navigation.
 */
export function projectPublicTicketResponse(raw: unknown): ProjectedPublicTicket | null {
  if (!isRecord(raw)) {
    return null;
  }

  const ticketCode = readString(raw, 'ticketCode');
  const status = raw.status;
  if (!ticketCode || ticketCode.trim().length === 0 || !isPublicTicketStatus(status)) {
    return null;
  }

  const ticketAccessToken = readString(raw, 'ticketAccessToken');

  return {
    ticketCode,
    sequenceNumber: readNumber(raw, 'sequenceNumber'),
    workDate: readString(raw, 'workDate'),
    serviceId: readString(raw, 'serviceId'),
    serviceCode: readString(raw, 'serviceCode'),
    serviceName: readString(raw, 'serviceName'),
    serviceStandardDuration: readNumber(raw, 'serviceStandardDuration'),
    appointmentCode: readString(raw, 'appointmentCode'),
    receptionPointId: readString(raw, 'receptionPointId'),
    receptionPointName: readString(raw, 'receptionPointName'),
    counterLabel: readString(raw, 'counterLabel'),
    recallCount: readNumber(raw, 'recallCount'),
    version: readNumber(raw, 'version'),
    autoCompleted: readBoolean(raw, 'autoCompleted'),
    actualDuration: readNumber(raw, 'actualDuration'),
    customerType: readCustomerType(raw.customerType),
    status,
    currentServingNumber: readString(raw, 'currentServingNumber'),
    queuePosition: readNumber(raw, 'queuePosition'),
    peopleAheadCount: readNumber(raw, 'peopleAheadCount'),
    estimatedWaitMinutes: readNumber(raw, 'estimatedWaitMinutes'),
    approachingTurnAlert: readBoolean(raw, 'approachingTurnAlert'),
    feedbackToken: readString(raw, 'feedbackToken'),
    feedbackExpiresAt: readString(raw, 'feedbackExpiresAt'),
    ...(ticketAccessToken ? { ticketAccessToken } : {}),
    issuedAt: readString(raw, 'issuedAt'),
    calledAt: readString(raw, 'calledAt'),
    servedAt: readString(raw, 'servedAt'),
    completedAt: readString(raw, 'completedAt'),
  };
}

/**
 * Projects a list of raw backend `TicketResponse` items (e.g. from
 * `GET /api/v1/public/tickets/recover`), dropping invalid rows and stripping
 * PII from every item.
 */
export function projectPublicTicketListResponse(raw: unknown): ProjectedPublicTicket[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const projected: ProjectedPublicTicket[] = [];
  for (const item of raw) {
    const ticket = projectPublicTicketResponse(item);
    if (ticket) {
      projected.push(ticket);
    }
  }
  return projected;
}
