import { z } from 'zod';

import { DEFAULT_TENANT_TIMEZONE } from '@/lib/bff/server-clock';

const nullableString = z
  .string()
  .nullish()
  .transform((value) => value ?? null);

const nullableInt = z
  .number()
  .int()
  .nullish()
  .transform((value) => value ?? null);

const nullableNumber = z
  .number()
  .nullish()
  .transform((value) => value ?? null);

const nullableBoolean = z
  .boolean()
  .nullish()
  .transform((value) => value ?? null);

const counterTicketStatusSchema = z.enum(['WAITING', 'CALLING', 'SERVING', 'COMPLETED', 'NO_SHOW']);

export type CounterTicketStatus = z.infer<typeof counterTicketStatusSchema>;

const counterCustomerTypeSchema = z.enum(['APPOINTMENT', 'WALK_IN']);

const nullableCustomerType = counterCustomerTypeSchema
  .nullish()
  .transform((value) => value ?? null);

const counterAppointmentStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
]);

export type CounterAppointmentStatus = z.infer<typeof counterAppointmentStatusSchema>;

const counterServiceStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);

const counterBoardTicketSchema = z.object({
  id: z.string().min(1),
  ticketCode: z.string().min(1),
  sequenceNumber: nullableInt,
  serviceId: nullableString,
  serviceCode: nullableString,
  serviceName: nullableString,
  customerType: nullableCustomerType,
  customerName: nullableString,
  customerPhone: nullableString,
  status: counterTicketStatusSchema,
  priorityScore: nullableInt,
  waitingMinutes: nullableInt,
  recallCount: nullableInt,
  version: nullableInt,
  autoCompleted: nullableBoolean,
  actualDuration: nullableInt,
  counterStaffId: nullableString,
  counterStaffName: nullableString,
  counterLabel: nullableString,
  providerId: nullableString,
  providerName: nullableString,
  issuedAt: nullableString,
  calledAt: nullableString,
  servedAt: nullableString,
  completedAt: nullableString,
  callEligible: nullableBoolean,
  callIneligibilityReason: nullableString,
});

export type CounterBoardTicket = z.infer<typeof counterBoardTicketSchema>;

const counterServicePointLoadSchema = z.object({
  staffId: nullableString,
  staffCode: nullableString,
  fullName: nullableString,
  busyServingCount: nullableInt,
  servedCountToday: nullableInt,
  available: nullableBoolean,
});

export type CounterServicePointLoad = z.infer<typeof counterServicePointLoadSchema>;

const nullishArray = <T extends z.ZodType>(schema: T) =>
  z
    .array(schema)
    .nullish()
    .transform((value) => value ?? []);

export const counterQueueBoardSchema = z.object({
  workDate: nullableString,
  serviceId: nullableString,
  waitingTickets: nullishArray(counterBoardTicketSchema),
  callingTickets: nullishArray(counterBoardTicketSchema),
  servingTickets: nullishArray(counterBoardTicketSchema),
  completedTickets: nullishArray(counterBoardTicketSchema),
  servicePoints: nullishArray(counterServicePointLoadSchema),
  autoCompleteEnabled: z.boolean().nullish(),
  autoCompletionEnabled: z.boolean().nullish(),
});

export type CounterQueueBoard = z.infer<typeof counterQueueBoardSchema>;

export const backendCounterQueueBoardSchema = z
  .object({
    workDate: nullableString,
    serviceId: nullableString,
    waitingTickets: nullishArray(counterBoardTicketSchema),
    callingTickets: nullishArray(counterBoardTicketSchema),
    servingTickets: nullishArray(counterBoardTicketSchema),
    completedTickets: nullishArray(counterBoardTicketSchema),
    specialists: nullishArray(counterServicePointLoadSchema),
    autoCompleteEnabled: z.boolean().nullish(),
    autoCompletionEnabled: z.boolean().nullish(),
  })
  .transform(({ specialists, ...rest }): CounterQueueBoard => ({
    ...rest,
    servicePoints: specialists,
  }));

/**
 * Resolves the Tenant auto-completion policy from the board snapshot. Until
 * the backend exposes a Counter Staff-readable setting, live backend behavior
 * remains enabled at the fixed 150% threshold.
 */
export function resolveBoardAutoCompletionEnabled(
  board: Pick<CounterQueueBoard, 'autoCompleteEnabled' | 'autoCompletionEnabled'> | null | undefined
): boolean {
  return board?.autoCompleteEnabled ?? board?.autoCompletionEnabled ?? true;
}

export const counterAppointmentSchema = z.object({
  id: z.string().min(1),
  appointmentCode: z.string().min(1),
  tenantCode: nullableString,
  tenantName: nullableString,
  userId: nullableString,
  serviceId: nullableString,
  serviceCode: nullableString,
  serviceName: nullableString,
  slotId: nullableString,
  workDate: nullableString,
  slotStart: nullableString,
  slotEnd: nullableString,
  customerName: nullableString,
  customerPhone: nullableString,
  customerEmail: nullableString,
  notes: nullableString,
  cancellationReason: nullableString,
  requestedProviderId: nullableString,
  requestedProviderCode: nullableString,
  requestedProviderName: nullableString,
  qrToken: nullableString,
  status: counterAppointmentStatusSchema,
  canModify: nullableBoolean,
  createdAt: nullableString,
  updatedAt: nullableString,
});

export type CounterAppointment = z.infer<typeof counterAppointmentSchema>;

export const counterTicketSchema = z.object({
  id: z.string().min(1),
  ticketCode: z.string().min(1),
  sequenceNumber: nullableInt,
  workDate: nullableString,
  serviceId: nullableString,
  serviceCode: nullableString,
  serviceName: nullableString,
  serviceStandardDuration: nullableInt,
  appointmentId: nullableString,
  appointmentCode: nullableString,
  receptionPointId: nullableString,
  receptionPointName: nullableString,
  counterStaffId: nullableString,
  counterStaffName: nullableString,
  counterLabel: nullableString,
  providerId: nullableString,
  providerName: nullableString,
  recallCount: nullableInt,
  version: nullableInt,
  autoCompleted: nullableBoolean,
  actualDuration: nullableInt,
  customerType: nullableCustomerType,
  customerName: nullableString,
  customerPhone: nullableString,
  status: counterTicketStatusSchema,
  currentServingNumber: nullableString,
  queuePosition: nullableInt,
  peopleAheadCount: nullableInt,
  estimatedWaitMinutes: nullableInt,
  approachingTurnAlert: nullableBoolean,
  feedbackToken: nullableString,
  feedbackExpiresAt: nullableString,
  issuedAt: nullableString,
  calledAt: nullableString,
  servedAt: nullableString,
  completedAt: nullableString,
});

export type CounterTicket = z.infer<typeof counterTicketSchema>;

export const counterServiceSchema = z.object({
  id: z.string().min(1),
  serviceCode: z.string().min(1),
  serviceName: z.string().min(1),
  standardDuration: nullableInt,
  price: nullableNumber,
  status: counterServiceStatusSchema,
  createdAt: nullableString,
  updatedAt: nullableString,
});

export type CounterService = z.infer<typeof counterServiceSchema>;

export const counterSnapshotSchema = z.object({
  board: counterQueueBoardSchema,
  appointments: z.array(counterAppointmentSchema),
  tickets: z.array(counterTicketSchema),
  serverTimeUtc: nullableString,
  tenantTimeZone: z.string().trim().min(1).default(DEFAULT_TENANT_TIMEZONE),
});

export type CounterSnapshot = z.infer<typeof counterSnapshotSchema>;
