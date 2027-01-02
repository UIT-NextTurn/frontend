import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import type { CounterLocalClaim } from './counter-queue-storage';
import { isCallingTicketClaimed } from './counter-queue-view';
import type { CounterBoardTicket, CounterServicePointLoad } from './counter-snapshot.schema';

export const AUTO_BALANCE_LABEL = 'Tự động cân bằng';
export const SERVICE_POINT_DOCK_TITLE = 'Điểm phục vụ khả dụng';
export const SELECTED_SERVICE_POINT_UNAVAILABLE_MESSAGE =
  'Điểm phục vụ đang chọn hiện không khả dụng - chọn Điểm phục vụ khác hoặc Tự động cân bằng.';
export const NO_AVAILABLE_SERVICE_POINT_MESSAGE =
  'Hiện không có Điểm phục vụ khả dụng để tiếp nhận khách. Vui lòng đợi một lượt phục vụ hoàn tất hoặc thử lại sau.';
export const APPOINTED_SERVICE_POINT_LOCK_MESSAGE = 'Phiếu đặt hẹn khóa chọn Điểm phục vụ.';

export type ServicePointDockState = 'available' | 'unavailable' | 'reserved' | 'committed';

export interface ServicePointDockItem {
  providerId: string | null;
  key: string;
  fullName: string;
  available: boolean;
  state: ServicePointDockState;
  selectable: boolean;
  selected: boolean;
  availabilityLabel: string;
  reservationLabel: string | null;
  commitmentLabel: string | null;
  busyServingCount: number;
  servedCountToday: number;
}

export interface BuildServicePointDockItemsInput {
  servicePoints: CounterServicePointLoad[];
  evaluation: CounterReservationEvaluation;
  selectedProviderId: string | null;
  isOverrideLocked: boolean;
}

export type ExplicitServicePointIssue =
  | { ok: true }
  | { ok: false; reason: 'reserved'; providerId: string; timeLabel: string; message: string }
  | { ok: false; reason: 'unavailable'; providerId: string; message: string };

export interface ResolveExplicitServicePointInput {
  providerId: string;
  servicePoints: CounterServicePointLoad[];
  evaluation: CounterReservationEvaluation;
}

export type ServeDispatchResolution =
  | { kind: 'appointed'; providerId: string }
  | { kind: 'explicit'; providerId: string }
  | { kind: 'auto' }
  | {
      kind: 'blocked';
      reason: 'reserved' | 'unavailable';
      providerId: string | null;
      message: string;
      timeLabel?: string;
    };

export interface ResolveServeDispatchInput {
  ticket: Pick<CounterBoardTicket, 'providerId'>;
  selectedProviderId: string | null;
  servicePoints: CounterServicePointLoad[];
  evaluation: CounterReservationEvaluation;
}

export function buildReservationBlockedMessage(timeLabel: string): string {
  return `Điểm phục vụ sắp có lịch hẹn ${timeLabel} - chọn người khác hoặc Tự động cân bằng`;
}

function resolveServicePointDockState(
  servicePoint: CounterServicePointLoad,
  evaluation: CounterReservationEvaluation
): ServicePointDockState {
  const providerId = servicePoint.staffId?.trim() || null;
  const reservation = providerId ? evaluation.reservationsByProviderId[providerId] : undefined;
  const commitment = providerId ? evaluation.commitmentsByProviderId[providerId] : undefined;
  const boardAvailable = servicePoint.available === true;

  if (commitment) {
    return 'committed';
  }
  if (reservation) {
    return 'reserved';
  }
  if (!boardAvailable) {
    return 'unavailable';
  }
  return 'available';
}

/**
 * Builds the ordered workload dock rows with effective availability,
 * reservation badges, appointed commitment state, and selection flags.
 */
export function buildServicePointDockItems(
  input: BuildServicePointDockItemsInput
): ServicePointDockItem[] {
  return input.servicePoints.map((servicePoint, index) => {
    const providerId = servicePoint.staffId?.trim() || null;
    const reservation = providerId
      ? input.evaluation.reservationsByProviderId[providerId]
      : undefined;
    const commitment = providerId
      ? input.evaluation.commitmentsByProviderId[providerId]
      : undefined;
    const state = resolveServicePointDockState(servicePoint, input.evaluation);

    const available = state === 'available';
    const selected = providerId !== null && providerId === input.selectedProviderId;

    return {
      providerId,
      key: providerId ?? (servicePoint.staffCode?.trim() || `service-point-${index}`),
      fullName: servicePoint.fullName?.trim() || servicePoint.staffCode?.trim() || 'Chưa ghi nhận',
      available,
      state,
      selectable: providerId !== null && available && !input.isOverrideLocked,
      selected,
      availabilityLabel: available ? 'Khả dụng' : 'Không khả dụng',
      reservationLabel:
        reservation && !commitment ? `Sắp có lịch hẹn ${reservation.slotStartLabel}` : null,
      commitmentLabel: commitment ? 'Đang giữ chỗ cho lịch hẹn' : null,
      busyServingCount: servicePoint.busyServingCount ?? 0,
      servedCountToday: servicePoint.servedCountToday ?? 0,
    };
  });
}

/**
 * Validates an explicit Service Point choice against the latest reservation
 * evaluation and board-reported availability.
 */
export function resolveExplicitServicePoint(
  input: ResolveExplicitServicePointInput
): ExplicitServicePointIssue {
  const committed = input.evaluation.commitmentsByProviderId[input.providerId];
  if (committed) {
    return {
      ok: false,
      reason: 'unavailable',
      providerId: input.providerId,
      message: SELECTED_SERVICE_POINT_UNAVAILABLE_MESSAGE,
    };
  }

  const reservation = input.evaluation.reservationsByProviderId[input.providerId];
  if (reservation) {
    return {
      ok: false,
      reason: 'reserved',
      providerId: input.providerId,
      timeLabel: reservation.slotStartLabel,
      message: buildReservationBlockedMessage(reservation.slotStartLabel),
    };
  }

  const servicePoint = input.servicePoints.find(
    (candidate) => candidate.staffId?.trim() === input.providerId
  );
  if (!servicePoint || servicePoint.available !== true) {
    return {
      ok: false,
      reason: 'unavailable',
      providerId: input.providerId,
      message: SELECTED_SERVICE_POINT_UNAVAILABLE_MESSAGE,
    };
  }

  return { ok: true };
}

/**
 * Resolves the `providerId` to send on `serve` under ADR-0004:
 * appointed tickets always send their appointed Service Point; walk-ins send
 * an explicit selection after action-time validation or omit `providerId` for
 * automatic balancing, which requires at least one effectively available
 * Service Point on the board before issuing a `serve` request.
 */
export function resolveServeDispatch(input: ResolveServeDispatchInput): ServeDispatchResolution {
  const appointedProviderId = input.ticket.providerId?.trim();
  if (appointedProviderId) {
    return { kind: 'appointed', providerId: appointedProviderId };
  }

  const selectedProviderId = input.selectedProviderId?.trim();
  if (!selectedProviderId) {
    const hasAvailableServicePoint = input.servicePoints.some(
      (servicePoint) => resolveServicePointDockState(servicePoint, input.evaluation) === 'available'
    );
    if (!hasAvailableServicePoint) {
      return {
        kind: 'blocked',
        reason: 'unavailable',
        providerId: null,
        message: NO_AVAILABLE_SERVICE_POINT_MESSAGE,
      };
    }
    return { kind: 'auto' };
  }

  const issue = resolveExplicitServicePoint({
    providerId: selectedProviderId,
    servicePoints: input.servicePoints,
    evaluation: input.evaluation,
  });
  if (!issue.ok) {
    return {
      kind: 'blocked',
      reason: issue.reason,
      providerId: selectedProviderId,
      message: issue.message,
      ...(issue.reason === 'reserved' ? { timeLabel: issue.timeLabel } : {}),
    };
  }

  return { kind: 'explicit', providerId: selectedProviderId };
}

/**
 * Explains why the currently selected Service Point cannot be served, or
 * returns null when no explicit issue exists.
 */
export function describeSelectedServicePointIssue(input: {
  selectedProviderId: string | null;
  servicePoints: CounterServicePointLoad[];
  evaluation: CounterReservationEvaluation;
}): string | null {
  const selectedProviderId = input.selectedProviderId?.trim();
  if (!selectedProviderId) {
    return null;
  }
  const issue = resolveExplicitServicePoint({
    providerId: selectedProviderId,
    servicePoints: input.servicePoints,
    evaluation: input.evaluation,
  });
  return issue.ok ? null : issue.message;
}

/**
 * Resolves the Counter Staff member's active CALLING ticket: the locally
 * claimed ticket when still CALLING, or the sole CALLING ticket otherwise.
 */
export function resolveActiveCallingTicket(
  tickets: CounterBoardTicket[],
  claim: CounterLocalClaim | null
): CounterBoardTicket | null {
  const callingTickets = tickets.filter((ticket) => ticket.status === 'CALLING');
  const claimed = callingTickets.find((ticket) => isCallingTicketClaimed(ticket, claim));
  if (claimed) {
    return claimed;
  }
  if (callingTickets.length === 1) {
    return callingTickets[0] ?? null;
  }
  return null;
}

/**
 * Returns the appointed CALLING ticket that locks dock override for the
 * active desk target, if any.
 */
export function findAppointedCallingTicket(
  tickets: CounterBoardTicket[],
  claim: CounterLocalClaim | null
): CounterBoardTicket | null {
  const activeTicket = resolveActiveCallingTicket(tickets, claim);
  if (!activeTicket?.providerId?.trim()) {
    return null;
  }
  return activeTicket;
}
