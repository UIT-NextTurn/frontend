import { z } from 'zod';

import { customerEmailSchema } from '@/features/customer-auth/customer-otp.schema';
import { DEFAULT_TENANT_TIMEZONE } from '@/lib/bff/server-clock';
import { bookedForModeSchema, type BookedForMode } from '@/lib/ledger/customer-ledger';

export const servicePointSelectionModeSchema = z.enum(['NONE', 'OPTIONAL']);
export type ServicePointSelectionMode = z.infer<typeof servicePointSelectionModeSchema>;

export interface CalendarSettingsWithMode {
  minLeadTimeHours: number;
  maxAdvanceBookingDays: number;
  cancellationDeadlineHours: number;
  servicePointSelectionMode: ServicePointSelectionMode;
  timeZone: string;
}

export const publicServicePointSchema = z.object({
  id: z.string().trim().min(1),
  staffCode: z.string().trim().min(1),
  fullName: z.string().trim().min(1),
});

export type PublicServicePoint = z.infer<typeof publicServicePointSchema>;

const servicePointDirectoryItemSchema = publicServicePointSchema.extend({
  availableDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
});

export type ServicePointDirectoryItem = z.infer<typeof servicePointDirectoryItemSchema>;

export const servicePointDirectoryResponseSchema = z.object({
  servicePointSelectionMode: servicePointSelectionModeSchema,
  minLeadTimeHours: z.number().int().nonnegative(),
  maxAdvanceBookingDays: z.number().int().nonnegative(),
  cancellationDeadlineHours: z.number().int().nonnegative(),
  timeZone: z.string().trim().min(1).default(DEFAULT_TENANT_TIMEZONE),
  windowDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  servicePoints: z.array(servicePointDirectoryItemSchema),
});

export type ServicePointDirectoryData = z.infer<typeof servicePointDirectoryResponseSchema>;

export const timeSlotSchema = z.object({
  id: z.string().trim().min(1),
  serviceId: z.string().trim().min(1),
  serviceName: z.string().trim().min(1),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slotStart: z.string().trim().min(1),
  slotEnd: z.string().trim().min(1),
  slotStartAt: z.string().trim().min(1).optional(),
  slotEndAt: z.string().trim().min(1).optional(),
  capacityPerSlot: z.number().int().nonnegative(),
  bookedCount: z.number().int().nonnegative(),
  availableCount: z.number().int().nonnegative(),
  status: z.string().trim().min(1),
  availableServicePointIds: z.array(z.string().trim().min(1)).optional(),
});

export type TimeSlot = z.infer<typeof timeSlotSchema>;

export const slotHoldingSchema = z.object({
  slotId: z.string().trim().min(1),
  holdingToken: z.string().trim().min(1),
  holdingExpiresAt: z.string().trim().min(1),
  status: z.string().trim().min(1),
  message: z.string().optional(),
});

export type SlotHolding = z.infer<typeof slotHoldingSchema>;

export const customerPhoneSchema = z
  .string()
  .trim()
  .regex(/^\d{10}$/, 'Số điện thoại phải gồm đúng 10 chữ số.');

export const createAppointmentRequestSchema = z.strictObject({
  slotId: z.string().trim().min(1, 'Vui lòng chọn khung giờ.'),
  holdingToken: z.string().trim().min(1, 'Phiên giữ chỗ không hợp lệ.'),
  customerName: z
    .string()
    .trim()
    .min(2, 'Họ tên phải có từ 2 đến 100 ký tự.')
    .max(100, 'Họ tên phải có từ 2 đến 100 ký tự.'),
  customerPhone: customerPhoneSchema,
  customerEmail: customerEmailSchema,
  notes: z
    .string()
    .trim()
    .max(255, 'Ghi chú tối đa 255 ký tự.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  requestedProviderId: z
    .string()
    .trim()
    .max(36, 'Mã điểm phục vụ không hợp lệ.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  bookingMode: z.enum(['self', 'delegated']).optional().default('self'),
});

export interface CreateAppointmentRequestPayload {
  slotId: string;
  holdingToken: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  notes?: string;
  requestedProviderId?: string;
  bookingMode?: 'self' | 'delegated';
}

export const backendAppointmentResponseSchema = z.object({
  id: z.string().optional(),
  appointmentCode: z.string().trim().min(1),
  tenantCode: z.string().trim().min(1),
  tenantName: z.string().trim().min(1),
  userId: z.string().optional(),
  serviceId: z.string().trim().min(1),
  serviceCode: z.string().trim().min(1),
  serviceName: z.string().trim().min(1),
  slotId: z.string().trim().min(1),
  workDate: z.string().trim().min(1),
  slotStart: z.string().trim().min(1),
  slotEnd: z.string().trim().min(1),
  customerName: z.string().trim().min(1),
  customerPhone: z.string().trim().min(1),
  customerEmail: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  requestedProviderId: z.string().nullable().optional(),
  requestedProviderCode: z.string().nullable().optional(),
  requestedProviderName: z.string().nullable().optional(),
  qrToken: z.string().optional(),
  status: z.string().trim().min(1),
  canModify: z.boolean().default(true),
  createdAt: z.string().trim().min(1),
});

export type BackendAppointmentResponse = z.infer<typeof backendAppointmentResponseSchema>;

export const createdAppointmentSummarySchema = z.object({
  appointmentCode: z.string().trim().min(1),
  tenantCode: z.string().trim().min(1),
  tenantName: z.string().trim().min(1),
  serviceId: z.string().trim().min(1),
  serviceCode: z.string().trim().min(1),
  serviceName: z.string().trim().min(1),
  slotId: z.string().trim().min(1),
  workDate: z.string().trim().min(1),
  slotStart: z.string().trim().min(1),
  slotEnd: z.string().trim().min(1),
  customerName: z.string().trim().min(1),
  customerPhoneMasked: z.string().trim().min(1),
  requestedProviderId: z.string().nullable().optional(),
  requestedProviderCode: z.string().nullable().optional(),
  requestedProviderName: z.string().nullable().optional(),
  status: z.string().trim().min(1),
  canModify: z.boolean(),
  createdAt: z.string().trim().min(1),
  bookedFor: bookedForModeSchema,
});

export type CreatedAppointmentSummary = z.infer<typeof createdAppointmentSummarySchema>;

export const bookingErrorEnvelopeSchema = z.object({
  success: z.literal(false).optional(),
  errorCode: z.string().optional(),
  message: z.string().optional(),
  retryAfterSeconds: z.number().int().nonnegative().optional(),
  data: z.record(z.string(), z.string()).optional(),
});

export interface BookingConfirmationBannerState {
  appointmentCode: string;
  serviceName: string;
  workDate: string;
  slotStart: string;
  slotEnd: string;
  requestedProviderName?: string | null;
  bookedFor: BookedForMode;
}

/**
 * Masks a 10-digit phone number for non-sensitive confirmation display.
 */
function maskCustomerPhone(phone: string): string {
  const digits = phone.trim();
  if (digits.length < 6) {
    return '***';
  }
  return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
}

/**
 * Strips internal identifiers (`id`, `userId`, `qrToken`) and raw contact PII
 * from an upstream AppointmentResponse before returning it to the browser.
 */
export function buildCreatedAppointmentSummary(
  upstream: BackendAppointmentResponse,
  bookedFor: BookedForMode
): CreatedAppointmentSummary {
  return {
    appointmentCode: upstream.appointmentCode,
    tenantCode: upstream.tenantCode,
    tenantName: upstream.tenantName,
    serviceId: upstream.serviceId,
    serviceCode: upstream.serviceCode,
    serviceName: upstream.serviceName,
    slotId: upstream.slotId,
    workDate: upstream.workDate,
    slotStart: upstream.slotStart,
    slotEnd: upstream.slotEnd,
    customerName: upstream.customerName,
    customerPhoneMasked: maskCustomerPhone(upstream.customerPhone),
    requestedProviderId: upstream.requestedProviderId ?? null,
    requestedProviderCode: upstream.requestedProviderCode ?? null,
    requestedProviderName: upstream.requestedProviderName ?? null,
    status: upstream.status,
    canModify: upstream.canModify,
    createdAt: upstream.createdAt,
    bookedFor,
  };
}
