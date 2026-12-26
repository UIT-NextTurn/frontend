import 'server-only';

import { z } from 'zod';

import { readLobbyDisplay, type LobbyDisplay, type LobbyTicket } from '@/lib/sse/lobby';
import { publicTicketStatusSchema } from '@/lib/sse/public-ticket';

export const publicCustomerTypeSchema = z.enum(['APPOINTMENT', 'WALK_IN']);

export type PublicCustomerType = z.infer<typeof publicCustomerTypeSchema>;

const nullableStringSchema = z.string().nullable().catch(null);
const nullableNumberSchema = z.number().nullable().catch(null);
const nullableBooleanSchema = z.boolean().nullable().catch(null);

const rawProjectedPublicTicketSchema = z.object({
  ticketCode: z.string().refine((value) => value.trim().length > 0),
  sequenceNumber: nullableNumberSchema,
  workDate: nullableStringSchema,
  serviceId: nullableStringSchema,
  serviceCode: nullableStringSchema,
  serviceName: nullableStringSchema,
  serviceStandardDuration: nullableNumberSchema,
  appointmentCode: nullableStringSchema,
  receptionPointId: nullableStringSchema,
  receptionPointName: nullableStringSchema,
  counterLabel: nullableStringSchema,
  recallCount: nullableNumberSchema,
  version: nullableNumberSchema,
  autoCompleted: nullableBooleanSchema,
  actualDuration: nullableNumberSchema,
  customerType: publicCustomerTypeSchema.nullable().catch(null),
  status: publicTicketStatusSchema,
  currentServingNumber: nullableStringSchema,
  queuePosition: nullableNumberSchema,
  peopleAheadCount: nullableNumberSchema,
  estimatedWaitMinutes: nullableNumberSchema,
  approachingTurnAlert: nullableBooleanSchema,
  feedbackToken: nullableStringSchema,
  feedbackExpiresAt: nullableStringSchema,
  ticketAccessToken: z.string().min(1).catch('').optional(),
  issuedAt: nullableStringSchema,
  calledAt: nullableStringSchema,
  servedAt: nullableStringSchema,
  completedAt: nullableStringSchema,
});

type RawProjectedPublicTicket = z.infer<typeof rawProjectedPublicTicketSchema>;

/**
 * Strictly allowlisted Public Queue Ticket projection schema returned by BFF
 * routes (`GET /api/public/tickets/[ticketCode]`,
 * `GET /api/public/[tenantSlug]/tickets/recover`, and check-in issuance
 * endpoints). Never includes `customerName`, `customerPhone`, `providerId`,
 * `providerName`, `counterStaffId`, or `counterStaffName` (ISS-010 §C8).
 */
export const projectedPublicTicketSchema = rawProjectedPublicTicketSchema.transform(
  ({
    ticketAccessToken,
    ...rest
  }): Omit<RawProjectedPublicTicket, 'ticketAccessToken'> & {
    ticketAccessToken?: string | null;
  } => (ticketAccessToken ? { ...rest, ticketAccessToken } : rest)
);

export type ProjectedPublicTicket = z.infer<typeof projectedPublicTicketSchema>;

export type ProjectedLobbyDisplay = LobbyDisplay;
export type ProjectedLobbyTicket = LobbyTicket;

const projectedPublicTicketListSchema = z
  .array(z.unknown())
  .transform((items): ProjectedPublicTicket[] =>
    items.flatMap((item) => {
      const parsed = projectedPublicTicketSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    })
  )
  .catch([]);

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
  const parsed = projectedPublicTicketSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Projects a list of raw backend `TicketResponse` items (e.g. from
 * `GET /api/v1/public/tickets/recover`), dropping invalid rows and stripping
 * PII from every item.
 */
export function projectPublicTicketListResponse(raw: unknown): ProjectedPublicTicket[] {
  return projectedPublicTicketListSchema.parse(raw);
}
