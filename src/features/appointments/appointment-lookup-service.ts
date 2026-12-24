import 'server-only';

import { z } from 'zod';

import type { CustomerTenantSession } from '@/lib/auth/customer-session';
import { getServerEnv } from '@/lib/env';
import type { WidgetSessionPayload } from '@/lib/widget/widget-session';

import {
  appointmentPublicSchema,
  appointmentStatusSchema,
  computeCheckInWindow,
  maskCustomerPhone,
  normalizeSlotTime,
  type AppointmentPublic,
} from './appointment.schema';

export const APPOINTMENT_LOOKUP_NOT_FOUND_MESSAGE =
  'Không tìm thấy lịch hẹn phù hợp. Vui lòng kiểm tra lại mã lịch hẹn và số điện thoại.';
export const APPOINTMENT_LOOKUP_UNAVAILABLE_MESSAGE =
  'Không thể kết nối đến nền tảng tra cứu lịch hẹn. Vui lòng thử lại sau.';
export const APPOINTMENT_LOOKUP_INVALID_MESSAGE =
  'Phản hồi tra cứu lịch hẹn không hợp lệ. Vui lòng thử lại sau.';
export const APPOINTMENT_VERIFICATION_REQUIRED_MESSAGE =
  'Vui lòng xác minh để xem thông tin lịch hẹn.';
export const APPOINTMENT_QR_VERIFICATION_REQUIRED_MESSAGE =
  'Vui lòng xác minh để hiện mã QR của lịch hẹn.';

const clockTimePattern = /^\d{1,2}:\d{2}(:\d{2})?$/;

export const backendAppointmentSchema = z.object({
  id: z.string().min(1),
  appointmentCode: z.string().min(1),
  tenantCode: z.string().min(1),
  tenantName: z.string().min(1),
  serviceId: z.string().min(1),
  serviceName: z.string().min(1),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}/),
  slotStart: z.string().regex(clockTimePattern),
  slotEnd: z.string().regex(clockTimePattern),
  customerName: z.string().nullable().optional(),
  customerPhone: z.string().min(1),
  customerEmail: z.string().nullable().optional(),
  requestedProviderId: z.string().nullable().optional(),
  requestedProviderName: z.string().nullable().optional(),
  qrToken: z.string().nullable().optional(),
  status: appointmentStatusSchema,
  canModify: z.boolean().optional(),
});

export type BackendAppointment = z.infer<typeof backendAppointmentSchema>;

const lookupEnvelopeSchema = z.object({
  success: z.literal(true),
  data: backendAppointmentSchema,
});

export type AppointmentLookupFetchResult =
  | { ok: true; appointment: BackendAppointment }
  | { ok: false; kind: 'not_found' }
  | { ok: false; kind: 'unavailable' }
  | { ok: false; kind: 'invalid_response' }
  | {
      ok: false;
      kind: 'upstream';
      upstreamStatus: number;
      payload: unknown;
      retryAfterHeader: string | null;
    };

export interface FetchAppointmentLookupInput {
  tenantCode: string;
  appointmentCode: string;
  customerPhone: string;
}

/**
 * Resolves one Appointment by exact `appointmentCode` plus `customerPhone`
 * through the public backend lookup. `appointmentId` never leaves this module
 * to a browser; only the route handler decides what to project.
 */
export async function fetchAppointmentByCodeAndPhone(
  input: FetchAppointmentLookupInput
): Promise<AppointmentLookupFetchResult> {
  let backendUrl: string;
  try {
    backendUrl = getServerEnv().backendUrl;
  } catch {
    return { ok: false, kind: 'unavailable' };
  }

  const search = new URLSearchParams({
    appointmentCode: input.appointmentCode,
    customerPhone: input.customerPhone,
  });

  let upstream: Response;
  try {
    upstream = await fetch(`${backendUrl}/api/v1/public/appointments/lookup?${search.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'X-Tenant-Code': input.tenantCode,
      },
      credentials: 'omit',
    });
  } catch {
    return { ok: false, kind: 'unavailable' };
  }

  let payload: unknown = null;
  try {
    payload = await upstream.json();
  } catch {
    payload = null;
  }

  if (upstream.status === 404) {
    return { ok: false, kind: 'not_found' };
  }

  if (!upstream.ok) {
    return {
      ok: false,
      kind: 'upstream',
      upstreamStatus: upstream.status,
      payload,
      retryAfterHeader: upstream.headers.get('retry-after'),
    };
  }

  const parsed = lookupEnvelopeSchema.safeParse(payload);
  if (!parsed.success) {
    return { ok: false, kind: 'invalid_response' };
  }

  return { ok: true, appointment: parsed.data.data };
}

/**
 * Projects a backend Appointment onto the Customer-safe confirmation shape. It
 * drops `id`, `qrToken`, `customerPhone`, `customerEmail`, `userId`, and notes,
 * and only surfaces the appointed Service Point when its id is present.
 */
export function toPublicAppointment(appointment: BackendAppointment): AppointmentPublic {
  const tenantName = appointment.tenantName.trim();
  const serviceName = appointment.serviceName.trim();
  const workDate = appointment.workDate.trim();
  const slotStart = normalizeSlotTime(appointment.slotStart);
  const slotEnd = normalizeSlotTime(appointment.slotEnd);
  const providerId = appointment.requestedProviderId?.trim();
  const providerName = appointment.requestedProviderName?.trim();
  const customerName = appointment.customerName?.trim();
  const hasCustomerEmail = Boolean(appointment.customerEmail?.trim());

  return appointmentPublicSchema.parse({
    appointmentCode: appointment.appointmentCode.trim(),
    status: appointment.status,
    tenantName,
    serviceId: appointment.serviceId.trim(),
    serviceName,
    workDate,
    slotStart,
    slotEnd,
    ...(providerId
      ? {
          requestedProviderId: providerId,
          ...(providerName ? { requestedProviderName: providerName } : {}),
        }
      : {}),
    ...(customerName ? { customerName } : {}),
    customerPhoneMasked: maskCustomerPhone(appointment.customerPhone),
    hasCustomerEmail,
    canModify: appointment.canModify === true,
    checkInWindow: computeCheckInWindow(slotStart),
  });
}

export type AppointmentSessionContact = Pick<
  CustomerTenantSession,
  'verifiedEmail' | 'claimedPhone'
>;

/**
 * Enforces that an authenticated Customer session owns the resolved
 * Appointment. Email-backed Appointments require the verified email and a
 * matching claimed phone when present; legacy email-less Appointments return
 * `false` so an email-only session cannot authorize mutations without
 * code-and-phone proof.
 */
export function sessionMatchesAppointment(
  appointment: BackendAppointment,
  session: AppointmentSessionContact
): boolean {
  if (session.claimedPhone && appointment.customerPhone !== session.claimedPhone) {
    return false;
  }

  const appointmentEmail = appointment.customerEmail?.trim().toLowerCase();
  if (!appointmentEmail) {
    return false;
  }

  return appointmentEmail === session.verifiedEmail.trim().toLowerCase();
}

/**
 * Enforces that an authenticated Widget SSO session owns the resolved
 * Appointment across email-asserted, phone-only (`email: ""`), and dual-asserted
 * Business identities.
 */
export function widgetSessionMatchesAppointment(
  appointment: BackendAppointment,
  widgetSession: Pick<WidgetSessionPayload, 'email' | 'phoneNumber'>
): boolean {
  const assertedPhone = widgetSession.phoneNumber.trim();
  const assertedEmail = widgetSession.email.trim().toLowerCase();
  if (!assertedPhone && !assertedEmail) {
    return false;
  }

  if (assertedPhone && appointment.customerPhone !== assertedPhone) {
    return false;
  }

  if (assertedEmail) {
    const appointmentEmail = appointment.customerEmail?.trim().toLowerCase();
    if (!appointmentEmail || appointmentEmail !== assertedEmail) {
      return false;
    }
  }

  return true;
}
