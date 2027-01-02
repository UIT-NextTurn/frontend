import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import {
  buildServicePointDockItems,
  type ServicePointDockItem,
} from './counter-service-point-dispatch';
import type { CounterBoardTicket, CounterServicePointLoad } from './counter-snapshot.schema';

export interface TicketReassignmentBlockState {
  isBlocked: boolean;
  reason: string | null;
}

export interface EvaluateTicketReassignmentBlockInput {
  ticket: Pick<
    CounterBoardTicket,
    'id' | 'status' | 'providerId' | 'providerName' | 'callEligible' | 'callIneligibilityReason'
  >;
  servicePoints: CounterServicePointLoad[];
  evaluation: CounterReservationEvaluation;
  conflictTicketId: string | null;
  conflictReason?: string | null;
}

export interface ReassignmentServicePointOption extends ServicePointDockItem {
  providerId: string;
  eligible: boolean;
}

export interface ReassignmentServicePointOptionsResult {
  options: ReassignmentServicePointOption[];
  eligibleCount: number;
}

/**
 * Evaluates whether an appointed `WAITING` or `CALLING` Queue Ticket is
 * currently blocked and should surface explicit Consensual Service Point
 * Reassignment recovery in the Counter Console.
 *
 * A ticket's own commitment entry in `evaluation.commitmentsByProviderId` is
 * never treated as blocking itself.
 */
export function evaluateTicketReassignmentBlock(
  input: EvaluateTicketReassignmentBlockInput
): TicketReassignmentBlockState {
  const { ticket, servicePoints, evaluation, conflictTicketId, conflictReason } = input;
  if (ticket.status !== 'WAITING' && ticket.status !== 'CALLING') {
    return { isBlocked: false, reason: null };
  }

  const providerId = ticket.providerId?.trim() || null;
  if (!providerId) {
    return { isBlocked: false, reason: null };
  }

  if (conflictTicketId === ticket.id) {
    return {
      isBlocked: true,
      reason:
        conflictReason?.trim() ||
        'Điểm phục vụ đặt hẹn hiện không khả dụng. Vui lòng chuyển Điểm phục vụ hoặc chờ Điểm phục vụ rảnh.',
    };
  }

  if (ticket.callEligible === false) {
    return {
      isBlocked: true,
      reason: ticket.callIneligibilityReason?.trim() || 'Điểm phục vụ đặt hẹn hiện không khả dụng.',
    };
  }

  const commitment = evaluation.commitmentsByProviderId[providerId];
  if (commitment && commitment.ticketId !== ticket.id) {
    return {
      isBlocked: true,
      reason: 'Điểm phục vụ đặt hẹn đang giữ chỗ cho lịch hẹn khác.',
    };
  }

  const reservation = evaluation.reservationsByProviderId[providerId];
  if (reservation) {
    return {
      isBlocked: true,
      reason: `Điểm phục vụ đặt hẹn sắp có lịch hẹn ${reservation.slotStartLabel}.`,
    };
  }

  const servicePoint = servicePoints.find((candidate) => candidate.staffId?.trim() === providerId);
  if (!servicePoint && servicePoints.length > 0) {
    return {
      isBlocked: true,
      reason: 'Không tìm thấy Điểm phục vụ đặt hẹn trong ca trực hiện tại.',
    };
  }
  if (servicePoint && servicePoint.available !== true) {
    return {
      isBlocked: true,
      reason: 'Điểm phục vụ đặt hẹn hiện đang bận hoặc không khả dụng.',
    };
  }

  return { isBlocked: false, reason: null };
}

/**
 * Builds the alternative Service Point list for Consensual Service Point
 * Reassignment, excluding the ticket's currently appointed Service Point and
 * allowing selection only for effectively `available` rows.
 */
export function buildReassignmentServicePointOptions(input: {
  servicePoints: CounterServicePointLoad[];
  evaluation: CounterReservationEvaluation;
  currentProviderId: string | null;
}): ReassignmentServicePointOptionsResult {
  const currentId = input.currentProviderId?.trim() || null;
  const dockItems = buildServicePointDockItems({
    servicePoints: input.servicePoints,
    evaluation: input.evaluation,
    selectedProviderId: null,
    isOverrideLocked: false,
  });

  const options: ReassignmentServicePointOption[] = [];
  let eligibleCount = 0;

  for (const item of dockItems) {
    if (!item.providerId || item.providerId === currentId) {
      continue;
    }
    const eligible = item.state === 'available';
    if (eligible) {
      eligibleCount += 1;
    }
    options.push({
      ...item,
      providerId: item.providerId,
      eligible,
    });
  }

  return { options, eligibleCount };
}
