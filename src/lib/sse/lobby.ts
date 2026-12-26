import { z } from 'zod';

import type { SseRecoveryPolicy } from './lifecycle';
import { publicTicketStatusSchema } from './public-ticket';

/** Same-origin public Lobby Display stream path (ADR-0002). */
export const LOBBY_STREAM_PATH = '/api/v1/public/queue/display/stream';

/** Named frames the Lobby stream can deliver, including the fallback name. */
export const LOBBY_STREAM_EVENT_NAMES = [
  'INITIAL_DISPLAY',
  'TICKET_CALLED',
  'TICKET_RECALLED',
  'TICKET_SERVING',
  'TICKET_COMPLETED',
  'TICKET_AUTO_COMPLETED',
  'TICKET_NO_SHOW',
  'lobby-update',
] as const;

/** Lobby recreates its EventSource after 1 s, 2 s, and 4 s. */
export const LOBBY_RECOVERY_DELAYS_MS = [1_000, 2_000, 4_000] as const;

/** After the retry budget is spent the Lobby retries every 60 s indefinitely. */
export const LOBBY_LOST_RETRY_DELAY_MS = 60_000;

const nullableStringSchema = z.string().nullable().catch(null);
const nullableNumberSchema = z.number().nullable().catch(null);

/** Allowlist schema for a Lobby card carrying only the fields the board may render or order by. */
export const lobbyTicketSchema = z.object({
  ticketCode: z.string().min(1),
  serviceName: z.string().min(1),
  counterLabel: nullableStringSchema,
  status: publicTicketStatusSchema.nullable().catch(null),
  recallCount: nullableNumberSchema,
  calledAt: nullableStringSchema,
  servedAt: nullableStringSchema,
});

/** A Lobby card carrying only the fields the board may render or order by. */
export type LobbyTicket = z.infer<typeof lobbyTicketSchema>;

const lobbyTicketListSchema = z
  .array(z.unknown())
  .transform((rows): LobbyTicket[] =>
    rows.flatMap((row) => {
      const parsed = lobbyTicketSchema.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    })
  )
  .catch([]);

/** Allowlist schema for the projected Lobby board state; customer identity is never carried. */
export const lobbyDisplaySchema = z.object({
  tenantCode: nullableStringSchema,
  workDate: nullableStringSchema,
  callingTickets: lobbyTicketListSchema,
  servingTickets: lobbyTicketListSchema,
  generatedAt: nullableStringSchema,
});

/** The projected Lobby board state; customer identity is never carried. */
export type LobbyDisplay = z.infer<typeof lobbyDisplaySchema>;

const lobbyDisplayPayloadSchema = z.object({
  display: lobbyDisplaySchema,
});

const lobbyTicketPayloadSchema = z.object({
  ticket: lobbyTicketSchema,
});

const lobbyAnnouncementPayloadSchema = z.object({
  announcementMessage: z.string(),
});

export interface LobbyStreamUpdate {
  isReset: boolean;
  payload: unknown;
}

/**
 * Builds the unauthenticated Lobby stream URL on the current origin. The
 * browser-native connection carries the tenant code as a query parameter.
 */
export function buildLobbyStreamUrl(tenantCode: string): string {
  const search = new URLSearchParams({ tenantCode });
  return `${LOBBY_STREAM_PATH}?${search.toString()}`;
}

/**
 * Lobby has no bootstrap and no manual refresh: recreate at 1 s, 2 s, and 4 s,
 * then stay in `lost` while retrying every 60 seconds indefinitely.
 */
export function createLobbyRecoveryPolicy(): SseRecoveryPolicy {
  return {
    onClosed: ({ closedCount }) => {
      const delayMs = LOBBY_RECOVERY_DELAYS_MS[closedCount - 1];
      if (delayMs !== undefined) {
        return { action: 'reconnect', delayMs };
      }

      return { action: 'lost', retryDelayMs: LOBBY_LOST_RETRY_DELAY_MS };
    },
  };
}

/**
 * Projects a raw Lobby Display payload onto the board allowlist. Fields outside
 * the allowlist, including customer identity, are dropped rather than merged.
 */
export function readLobbyDisplay(value: unknown): LobbyDisplay | null {
  const parsed = lobbyDisplaySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Reads the full display snapshot carried by a Lobby stream payload. */
export function readLobbyDisplayFromPayload(payload: unknown): LobbyDisplay | null {
  const parsed = lobbyDisplayPayloadSchema.safeParse(payload);
  return parsed.success ? parsed.data.display : null;
}

/**
 * Reads the affected ticket carried by a Lobby stream payload through the
 * public `LobbyTicket` allowlist, dropping unknown fields and customer PII.
 */
export function readLobbyTicketFromPayload(payload: unknown): LobbyTicket | null {
  const parsed = lobbyTicketPayloadSchema.safeParse(payload);
  return parsed.success ? parsed.data.ticket : null;
}

/** Reads the optional announcement message carried by a Lobby stream payload. */
export function readLobbyAnnouncementFromPayload(payload: unknown): string | null {
  const parsed = lobbyAnnouncementPayloadSchema.safeParse(payload);
  return parsed.success ? parsed.data.announcementMessage : null;
}

/**
 * Applies one stream frame to the board. A frame that carries a display
 * replaces the board wholesale; a reset without a display clears it.
 */
export function applyLobbyStreamUpdate(
  previous: LobbyDisplay | null,
  update: LobbyStreamUpdate
): LobbyDisplay | null {
  const display = readLobbyDisplayFromPayload(update.payload);
  if (display) {
    return display;
  }

  return update.isReset ? null : previous;
}
