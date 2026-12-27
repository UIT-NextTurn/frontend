import type { MockRouteHandler } from './mock-backend-types';

export interface MockCounterBoardTicket {
  id: string;
  ticketCode: string;
  sequenceNumber: number;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  serviceStandardDuration: number;
  customerType: 'APPOINTMENT' | 'WALK_IN';
  customerName: string;
  customerPhone: string;
  status: 'WAITING' | 'CALLING' | 'SERVING' | 'COMPLETED' | 'NO_SHOW';
  priorityScore: number;
  waitingMinutes: number;
  recallCount: number;
  version: number;
  autoCompleted: boolean;
  actualDuration: number | null;
  counterStaffId: string | null;
  counterStaffName: string | null;
  counterLabel: string | null;
  providerId: string | null;
  providerName: string | null;
  receptionPointId: string;
  receptionPointName: string;
  issuedAt: string;
  calledAt: string | null;
  servedAt: string | null;
  completedAt: string | null;
  callEligible: boolean;
  callIneligibilityReason: string | null;
}

export interface MockCounterReceptionPoint {
  id: string;
  pointCode: string;
  pointName: string;
  locationLabel: string | null;
  serviceId: string | null;
  serviceCode: string | null;
  serviceName: string | null;
  qrMode: 'DYNAMIC' | 'STATIC';
  rotationSeconds: number;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
  updatedAt: string;
}

export interface CounterCallRecord {
  ticketId?: string;
  action: 'call-next' | 'recall' | 'serve' | 'complete' | 'no-show';
  body: Record<string, unknown>;
}

export interface CounterMockState {
  waitingTickets: MockCounterBoardTicket[];
  callingTickets: MockCounterBoardTicket[];
  servingTickets: MockCounterBoardTicket[];
  completedTickets: MockCounterBoardTicket[];
  specialists: Array<{
    staffId: string;
    staffCode: string;
    fullName: string;
    busyServingCount: number;
    servedCountToday: number;
    available: boolean;
  }>;
  appointments: Array<Record<string, unknown>>;
  receptionPoints: MockCounterReceptionPoint[];
  qrTokensByPointId: Map<string, string>;
  boardFetchCount: number;
  actionCalls: CounterCallRecord[];
  appointmentCancelCalls: Array<{ appointmentId: string; body: Record<string, unknown> }>;
  appointmentRescheduleCalls: Array<{ appointmentId: string; body: Record<string, unknown> }>;
  appointmentMutationFailures: Map<string, { status: number; errorCode: string; message: string }>;
  conflictTicketIds: Set<string>;
  onConflictRefetchState: Map<string, 'SERVING' | 'COMPLETED' | 'NO_SHOW'>;
}

export function createCounterMockState(): CounterMockState {
  return {
    waitingTickets: [],
    callingTickets: [],
    servingTickets: [],
    completedTickets: [],
    specialists: [],
    appointments: [],
    receptionPoints: [],
    qrTokensByPointId: new Map(),
    boardFetchCount: 0,
    actionCalls: [],
    appointmentCancelCalls: [],
    appointmentRescheduleCalls: [],
    appointmentMutationFailures: new Map(),
    conflictTicketIds: new Set(),
    onConflictRefetchState: new Map(),
  };
}

export function resetCounterMockState(state: CounterMockState): void {
  state.waitingTickets = [];
  state.callingTickets = [];
  state.servingTickets = [];
  state.completedTickets = [];
  state.specialists = [];
  state.appointments = [];
  state.receptionPoints = [];
  state.qrTokensByPointId.clear();
  state.boardFetchCount = 0;
  state.actionCalls = [];
  state.appointmentCancelCalls = [];
  state.appointmentRescheduleCalls = [];
  state.appointmentMutationFailures.clear();
  state.conflictTicketIds.clear();
  state.onConflictRefetchState.clear();
}

function toFullTicket(ticket: MockCounterBoardTicket): Record<string, unknown> {
  return {
    id: ticket.id,
    ticketCode: ticket.ticketCode,
    sequenceNumber: ticket.sequenceNumber,
    workDate: new Date().toISOString().slice(0, 10),
    serviceId: ticket.serviceId,
    serviceCode: ticket.serviceCode,
    serviceName: ticket.serviceName,
    serviceStandardDuration: ticket.serviceStandardDuration,
    appointmentId: null,
    appointmentCode: null,
    receptionPointId: ticket.receptionPointId,
    receptionPointName: ticket.receptionPointName,
    counterStaffId: ticket.counterStaffId,
    counterStaffName: ticket.counterStaffName,
    counterLabel: ticket.counterLabel,
    providerId: ticket.providerId,
    providerName: ticket.providerName,
    recallCount: ticket.recallCount,
    version: ticket.version,
    autoCompleted: ticket.autoCompleted,
    actualDuration: ticket.actualDuration,
    customerType: ticket.customerType,
    customerName: ticket.customerName,
    customerPhone: ticket.customerPhone,
    status: ticket.status,
    currentServingNumber: null,
    queuePosition: null,
    peopleAheadCount: null,
    estimatedWaitMinutes: null,
    approachingTurnAlert: false,
    feedbackToken: null,
    feedbackExpiresAt: null,
    issuedAt: ticket.issuedAt,
    calledAt: ticket.calledAt,
    servedAt: ticket.servedAt,
    completedAt: ticket.completedAt,
  };
}

function findTicketInState(
  counterState: CounterMockState,
  ticketId: string
): MockCounterBoardTicket | null {
  for (const list of [
    counterState.callingTickets,
    counterState.servingTickets,
    counterState.waitingTickets,
    counterState.completedTickets,
  ]) {
    const found = list.find((item) => item.id === ticketId);
    if (found) {
      return found;
    }
  }
  return null;
}

function removeTicketFromColumns(counterState: CounterMockState, ticketId: string): void {
  counterState.waitingTickets = counterState.waitingTickets.filter((t) => t.id !== ticketId);
  counterState.callingTickets = counterState.callingTickets.filter((t) => t.id !== ticketId);
  counterState.servingTickets = counterState.servingTickets.filter((t) => t.id !== ticketId);
  counterState.completedTickets = counterState.completedTickets.filter((t) => t.id !== ticketId);
}

/**
 * Counter Staff workstation, intake, and QR stand mock route handlers.
 */
export function createMockCounterRoutes(counterState: CounterMockState): MockRouteHandler[] {
  return [
    async (ctx) => {
      const { request, response, requestUrl, pathName, mockUrl, readJsonBody, writeJson } = ctx;

      if (request.method === 'GET' && pathName === '/api/v1/queue/board') {
        counterState.boardFetchCount += 1;
        const serviceId = requestUrl.searchParams.get('serviceId')?.trim() || null;
        const filterByService = (list: MockCounterBoardTicket[]) =>
          serviceId ? list.filter((item) => item.serviceId === serviceId) : list;

        writeJson(response, 200, {
          success: true,
          data: {
            workDate: new Date().toISOString().slice(0, 10),
            serviceId,
            waitingTickets: filterByService(counterState.waitingTickets),
            callingTickets: filterByService(counterState.callingTickets),
            servingTickets: filterByService(counterState.servingTickets),
            completedTickets: filterByService(counterState.completedTickets),
            specialists: counterState.specialists,
            autoCompleteEnabled: true,
          },
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/appointments') {
        writeJson(response, 200, {
          success: true,
          data: counterState.appointments,
        });
        return true;
      }

      const appointmentCancelMatch = /^\/api\/v1\/appointments\/([^/]+)\/cancel$/.exec(pathName);
      if (request.method === 'POST' && appointmentCancelMatch) {
        const appointmentId = decodeURIComponent(appointmentCancelMatch[1]);
        const body = await readJsonBody(request);
        counterState.appointmentCancelCalls.push({ appointmentId, body });

        const failure = counterState.appointmentMutationFailures.get(appointmentId);
        if (failure) {
          writeJson(response, failure.status, {
            success: false,
            errorCode: failure.errorCode,
            message: failure.message,
          });
          return true;
        }

        const record = counterState.appointments.find((item) => item.id === appointmentId);
        if (!record) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'APPT_001',
            message: 'Appointment not found',
          });
          return true;
        }

        record.status = 'CANCELLED';
        record.canModify = false;
        writeJson(response, 200, {
          success: true,
          data: record,
        });
        return true;
      }

      const appointmentRescheduleMatch = /^\/api\/v1\/appointments\/([^/]+)\/reschedule$/.exec(
        pathName
      );
      if (request.method === 'PUT' && appointmentRescheduleMatch) {
        const appointmentId = decodeURIComponent(appointmentRescheduleMatch[1]);
        const body = await readJsonBody(request);
        counterState.appointmentRescheduleCalls.push({ appointmentId, body });

        const failure = counterState.appointmentMutationFailures.get(appointmentId);
        if (failure) {
          writeJson(response, failure.status, {
            success: false,
            errorCode: failure.errorCode,
            message: failure.message,
          });
          return true;
        }

        const record = counterState.appointments.find((item) => item.id === appointmentId);
        if (!record) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'APPT_001',
            message: 'Appointment not found',
          });
          return true;
        }

        if (typeof body.newSlotId === 'string') {
          record.slotId = body.newSlotId;
          const slotMatch = /^slot-(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})$/.exec(body.newSlotId);
          if (slotMatch) {
            record.workDate = slotMatch[1];
            record.slotStart = `${slotMatch[2]}:${slotMatch[3]}:00`;
            record.slotEnd = `${slotMatch[2]}:30:00`;
          }
        }
        writeJson(response, 200, {
          success: true,
          data: record,
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/tickets') {
        const allTickets = [
          ...counterState.waitingTickets,
          ...counterState.callingTickets,
          ...counterState.servingTickets,
          ...counterState.completedTickets,
        ];
        writeJson(response, 200, {
          success: true,
          data: allTickets.map(toFullTicket),
        });
        return true;
      }

      if (request.method === 'POST' && pathName === '/api/v1/queue/call-next') {
        const body = await readJsonBody(request);
        counterState.actionCalls.push({ action: 'call-next', body });

        const serviceId = typeof body.serviceId === 'string' ? body.serviceId : '';
        const nextIndex = counterState.waitingTickets.findIndex(
          (item) => !serviceId || item.serviceId === serviceId
        );
        if (nextIndex === -1) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'QUEUE_002',
            message: 'Queue is empty',
          });
          return true;
        }

        const [ticket] = counterState.waitingTickets.splice(nextIndex, 1);
        const updated: MockCounterBoardTicket = {
          ...ticket,
          status: 'CALLING',
          counterStaffId: 'user-cs-1',
          counterStaffName: 'Lê Minh',
          counterLabel: typeof body.counterLabel === 'string' ? body.counterLabel : 'Quầy 01',
          calledAt: new Date().toISOString(),
          version: ticket.version + 1,
        };
        counterState.callingTickets.unshift(updated);

        writeJson(response, 200, {
          success: true,
          data: toFullTicket(updated),
        });
        return true;
      }

      const transitionMatch =
        /^\/api\/v1\/queue\/tickets\/([^/]+)\/(recall|serve|complete|no-show)$/.exec(pathName);
      if (request.method === 'POST' && transitionMatch) {
        const ticketId = decodeURIComponent(transitionMatch[1]);
        const action = transitionMatch[2] as 'recall' | 'serve' | 'complete' | 'no-show';
        const body = await readJsonBody(request);
        counterState.actionCalls.push({ ticketId, action, body });

        const existing = findTicketInState(counterState, ticketId);
        if (!existing) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'TICKET_001',
            message: 'Ticket not found',
          });
          return true;
        }

        if (counterState.conflictTicketIds.has(ticketId)) {
          counterState.conflictTicketIds.delete(ticketId);
          const nextState = counterState.onConflictRefetchState.get(ticketId);
          if (nextState) {
            removeTicketFromColumns(counterState, ticketId);
            const moved: MockCounterBoardTicket = {
              ...existing,
              status: nextState,
              version: existing.version + 1,
              servedAt: nextState === 'SERVING' ? new Date().toISOString() : existing.servedAt,
              completedAt:
                nextState === 'COMPLETED' ? new Date().toISOString() : existing.completedAt,
            };
            if (nextState === 'SERVING') {
              counterState.servingTickets.unshift(moved);
            } else if (nextState === 'COMPLETED') {
              counterState.completedTickets.unshift(moved);
            }
          }
          writeJson(response, 409, {
            success: false,
            errorCode: 'QUEUE_012',
            message: 'Optimistic lock conflict on ticket',
          });
          return true;
        }

        if (typeof body.expectedVersion === 'number' && body.expectedVersion !== existing.version) {
          writeJson(response, 409, {
            success: false,
            errorCode: 'QUEUE_012',
            message: 'Expected version mismatch',
          });
          return true;
        }

        removeTicketFromColumns(counterState, ticketId);

        let updated: MockCounterBoardTicket;
        if (action === 'recall') {
          updated = {
            ...existing,
            status: 'CALLING',
            recallCount: existing.recallCount + 1,
            counterLabel:
              typeof body.counterLabel === 'string' && body.counterLabel.trim()
                ? body.counterLabel.trim()
                : existing.counterLabel,
            version: existing.version + 1,
          };
          counterState.callingTickets.unshift(updated);
        } else if (action === 'serve') {
          const providerId = typeof body.providerId === 'string' ? body.providerId : null;
          const specialist = providerId
            ? counterState.specialists.find((sp) => sp.staffId === providerId)
            : null;
          updated = {
            ...existing,
            status: 'SERVING',
            providerId: providerId ?? existing.providerId,
            providerName: specialist?.fullName ?? existing.providerName ?? 'Bác sĩ Lan',
            servedAt: new Date().toISOString(),
            version: existing.version + 1,
          };
          counterState.servingTickets.unshift(updated);
        } else if (action === 'complete') {
          updated = {
            ...existing,
            status: 'COMPLETED',
            completedAt: new Date().toISOString(),
            actualDuration: 15,
            version: existing.version + 1,
          };
          counterState.completedTickets.unshift(updated);
        } else {
          updated = {
            ...existing,
            status: 'NO_SHOW',
            version: existing.version + 1,
          };
        }

        writeJson(response, 200, {
          success: true,
          data: toFullTicket(updated),
        });
        return true;
      }

      if (request.method === 'GET' && pathName === '/api/v1/check-in/reception-points') {
        writeJson(response, 200, {
          success: true,
          data: counterState.receptionPoints,
        });
        return true;
      }

      const qrMatch = /^\/api\/v1\/check-in\/reception-points\/([^/]+)\/qr$/.exec(pathName);
      if (request.method === 'GET' && qrMatch) {
        const pointId = decodeURIComponent(qrMatch[1]);
        const point = counterState.receptionPoints.find((item) => item.id === pointId);
        if (!point) {
          writeJson(response, 404, {
            success: false,
            errorCode: 'CHECKIN_004',
            message: 'Reception point not found',
          });
          return true;
        }
        if (point.status !== 'ACTIVE') {
          writeJson(response, 400, {
            success: false,
            errorCode: 'CHECKIN_003',
            message: 'Reception point is inactive',
          });
          return true;
        }

        const qrToken = counterState.qrTokensByPointId.get(pointId) ?? `dyn-tok-${pointId}`;
        const now = new Date();
        const expires = new Date(now.getTime() + point.rotationSeconds * 1000);
        writeJson(response, 200, {
          success: true,
          data: {
            receptionPointId: point.id,
            pointCode: point.pointCode,
            pointName: point.pointName,
            locationLabel: point.locationLabel,
            tenantCode: 'pk-alpha',
            serviceId: point.serviceId,
            serviceCode: point.serviceCode,
            serviceName: point.serviceName,
            qrMode: point.qrMode,
            qrToken,
            checkInUrl: `${mockUrl}/pk-alpha/check-in?token=${encodeURIComponent(qrToken)}`,
            rotationSeconds: point.rotationSeconds,
            issuedAt: now.toISOString(),
            expiresAt: expires.toISOString(),
            remainingSeconds: point.rotationSeconds,
          },
        });
        return true;
      }

      return false;
    },
  ];
}
