import { sanitizeCounterErrorText } from '@/lib/bff/counter-error-copy';
import { isRecord } from '@/lib/sse/projection';

import type {
  CounterBoardTicket,
  CounterService,
  CounterSnapshot,
  CounterTicketStatus,
} from './counter-snapshot.schema';
import { normalizeCounterCallLabel, type CounterLocalClaim } from './counter-queue-storage';

export const MISSING_CALL_LABEL_MESSAGE = 'Nhập quầy phục vụ trước khi gọi số';
export const COUNTER_BUSY_MESSAGE =
  'Bạn đang có một lượt gọi chưa xử lý xong. Vui lòng xử lý xong lượt hiện tại trước khi gọi số tiếp theo.';
export const CALL_NEXT_ERROR_FALLBACK = 'Không thể gọi số tiếp theo. Vui lòng thử lại.';
export const TRANSITION_ERROR_FALLBACK = 'Không thể thực hiện thao tác. Vui lòng thử lại.';
export const QUEUE_CONFLICT_FALLBACK_MESSAGE =
  'Phiếu thứ tự đã được thay đổi bởi thao tác khác. Vui lòng kiểm tra lại trạng thái mới nhất trước khi thực hiện.';

export interface CounterErrorInfo {
  status?: number;
  errorCode?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
}

export interface SnapshotTicketState {
  status: CounterTicketStatus | null;
  autoCompleted: boolean;
}

function readFieldErrors(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') {
      result[key] = entry;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * Returns only ACTIVE Services for the scope selector while preserving the
 * backend catalog order.
 */
export function selectActiveServices(services: CounterService[]): CounterService[] {
  return services.filter((service) => service.status === 'ACTIVE');
}

/**
 * Determines ownership strictly from the locally recorded claim, never from a
 * display name.
 */
export function isCallingTicketClaimed(
  ticket: CounterBoardTicket,
  claim: CounterLocalClaim | null | undefined
): boolean {
  if (!claim) {
    return false;
  }
  return (
    ticket.id === claim.ticketId &&
    ticket.counterStaffId !== null &&
    ticket.counterStaffId === claim.counterStaffId
  );
}

/**
 * Filters the CALLING column to its expected state and pins the locally
 * claimed card at the top while keeping every other card in backend order.
 */
export function getCallingColumnTickets(
  tickets: CounterBoardTicket[],
  claim: CounterLocalClaim | null
): CounterBoardTicket[] {
  const calling = tickets.filter((ticket) => ticket.status === 'CALLING');
  const claimedIndex = calling.findIndex((ticket) => isCallingTicketClaimed(ticket, claim));
  if (claimedIndex <= 0) {
    return calling;
  }
  const claimed = calling[claimedIndex];
  if (!claimed) {
    return calling;
  }
  return [claimed, ...calling.slice(0, claimedIndex), ...calling.slice(claimedIndex + 1)];
}

/**
 * Filters a board array to tickets whose status matches the column so stale
 * cards that left their expected state disappear after a refresh.
 */
export function getStatusColumnTickets(
  tickets: CounterBoardTicket[],
  status: CounterTicketStatus
): CounterBoardTicket[] {
  return tickets.filter((ticket) => ticket.status === status);
}

/**
 * A waiting card is visually disabled only when the backend explicitly
 * supplies `callEligible=false`; the console never invents lock states.
 */
export function isWaitingTicketLocked(ticket: CounterBoardTicket): boolean {
  return ticket.callEligible === false;
}

/**
 * Returns an inline note on CALLING cards when the desk Call Label input
 * differs from the label the card was called with.
 */
export function getCallLabelDiffNote(
  ticket: CounterBoardTicket,
  deskCallLabel: string
): string | null {
  const deskLabel = normalizeCounterCallLabel(deskCallLabel);
  const calledLabel = ticket.counterLabel?.trim() ?? '';
  if (deskLabel === calledLabel) {
    return null;
  }
  if (!deskLabel) {
    return 'Nhập quầy phục vụ rồi bấm Gọi lại để cập nhật.';
  }
  return `Gọi lại sẽ cập nhật quầy phục vụ thành: ${deskLabel}.`;
}

/**
 * Resolves the latest known status and auto-complete flag for a ticket in the
 * shared snapshot.
 */
export function findSnapshotTicketState(
  snapshot: CounterSnapshot,
  ticketId: string
): SnapshotTicketState {
  const fullTicket = snapshot.tickets.find((ticket) => ticket.id === ticketId);
  const boardColumns = [
    snapshot.board.waitingTickets,
    snapshot.board.callingTickets,
    snapshot.board.servingTickets,
    snapshot.board.completedTickets,
  ];
  for (const column of boardColumns) {
    const found = column.find((ticket) => ticket.id === ticketId);
    if (found) {
      return {
        status: found.status,
        autoCompleted: fullTicket?.autoCompleted ?? found.autoCompleted ?? false,
      };
    }
  }
  if (fullTicket) {
    return {
      status: fullTicket.status,
      autoCompleted: fullTicket.autoCompleted ?? false,
    };
  }
  return { status: null, autoCompleted: false };
}

export function resolveAutoCompletedToast(ticketCode: string): string {
  return `Nền tảng đã tự động hoàn thành phiếu thứ tự ${ticketCode} (vượt 150% định mức).`;
}

/**
 * Explains via toast why a stale card left its expected column after a
 * conflict refresh.
 */
export function resolveStaleTicketToast(ticketCode: string, state: SnapshotTicketState): string {
  switch (state.status) {
    case null:
      return `Phiếu ${ticketCode} không còn trong hàng đợi hiện tại.`;
    case 'COMPLETED':
      return state.autoCompleted
        ? resolveAutoCompletedToast(ticketCode)
        : `Phiếu ${ticketCode} đã được hoàn thành bởi thao tác khác.`;
    case 'NO_SHOW':
      return `Phiếu ${ticketCode} đã được đánh dấu vắng mặt bởi thao tác khác.`;
    case 'SERVING':
      return `Phiếu ${ticketCode} đã được tiếp nhận phục vụ bởi thao tác khác.`;
    case 'CALLING':
      return `Phiếu ${ticketCode} đang được gọi bởi thao tác khác.`;
    case 'WAITING':
      return `Phiếu ${ticketCode} đã trở lại hàng chờ.`;
  }
}

/**
 * Extracts `status`, `errorCode`, `message`, and `fieldErrors` from a thrown
 * Counter API error without relying on a specific error class instance.
 */
export function readCounterErrorInfo(error: unknown): CounterErrorInfo | null {
  if (!isRecord(error)) {
    return null;
  }
  const message = typeof error.message === 'string' ? error.message : undefined;
  const status = typeof error.status === 'number' ? error.status : undefined;
  const errorCode = typeof error.errorCode === 'string' ? error.errorCode : undefined;
  const fieldErrors = readFieldErrors(error.fieldErrors);
  if (status === undefined && errorCode === undefined) {
    return null;
  }
  return { status, errorCode, message, ...(fieldErrors ? { fieldErrors } : {}) };
}

/**
 * Resolves a plain Vietnamese error message with raw error-code and
 * `chuyên viên` sanitization.
 */
export function resolveCounterErrorMessage(error: unknown, fallback: string): string {
  const info = readCounterErrorInfo(error);
  const rawMessage = info?.message ?? (error instanceof Error ? error.message : undefined) ?? '';
  const sanitized = sanitizeCounterErrorText(rawMessage);
  return sanitized.length > 0 ? sanitized : fallback;
}
