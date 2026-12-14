import {
  clearWidgetClosureToken,
  setWidgetClosureToken,
  setWidgetLookupAttestation,
} from '@/features/widget/widget-session-closure';

import {
  APPOINTMENT_CONNECTION_ERROR_MESSAGE,
  APPOINTMENT_RESPONSE_ERROR_MESSAGE,
  AppointmentApiError,
  cancelAppointment,
  fetchAppointmentConfirmation,
  formatDeadlineExceededMessage,
  lookupAppointment,
  rescheduleAppointment,
  resolveAppointmentErrorMessage,
  revealAppointmentQr,
} from './appointment-api';
import type { AppointmentConfirmationData } from './appointment.schema';

const confirmationData: AppointmentConfirmationData = {
  appointment: {
    appointmentCode: 'APT-20261211-0007',
    status: 'CONFIRMED',
    tenantName: 'Phòng khám Alpha',
    serviceId: 'svc-1',
    serviceName: 'Khám tổng quát',
    workDate: '2026-01-12',
    slotStart: '08:15',
    slotEnd: '08:45',
    customerPhoneMasked: '**** 5678',
    hasCustomerEmail: true,
    canModify: true,
    checkInWindow: { opensAt: '08:00', closesAt: '08:25' },
  },
  qrReveal: { immediate: true },
};

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('appointment api client', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('posts the lookup body to the BFF and returns confirmation data', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: confirmationData }));

    const data = await lookupAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });

    expect(data).toEqual(confirmationData);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('/api/public/pk-alpha/appointments/lookup');
    expect(init?.method).toBe('POST');
    expect(init?.cache).toBe('no-store');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.body).toBe(
      JSON.stringify({
        appointmentCode: 'APT-20261211-0007',
        customerPhone: '0912345678',
      })
    );
  });

  it('fetches the confirmation without a phone in the URL', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: confirmationData }));

    const data = await fetchAppointmentConfirmation({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
    });

    expect(data).toEqual(confirmationData);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('/api/public/pk-alpha/appointments/APT-20261211-0007');
    expect(init?.method).toBe('GET');
    expect(String(url)).not.toContain('0912345678');
  });

  it('marks 401 responses as verification-required', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'SYS_001',
          message: 'Vui lòng xác minh để xem thông tin lịch hẹn.',
          requiresVerification: true,
        },
        401
      )
    );

    await expect(
      fetchAppointmentConfirmation({
        tenantSlug: 'pk-alpha',
        appointmentCode: 'APT-20261211-0007',
      })
    ).rejects.toMatchObject({
      status: 401,
      requiresVerification: true,
      message: 'Vui lòng xác minh để xem thông tin lịch hẹn.',
    });
  });

  it('reveals the QR token with an optional phone and never stores it', async () => {
    const storageSpy = jest.spyOn(Storage.prototype, 'setItem');
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { qrToken: 'qr-token-1' } }));

    const token = await revealAppointmentQr({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    });

    expect(token).toBe('qr-token-1');
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('/api/public/pk-alpha/appointments/APT-20261211-0007/qr');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ customerPhone: '0912345678' }));
    expect(storageSpy).not.toHaveBeenCalled();
  });

  it('parses dynamic 429 seconds from the header and body', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'SYS_001',
          message: 'Bạn đã thực hiện quá nhiều yêu cầu. Vui lòng thử lại sau 12 giây.',
        },
        429,
        { 'retry-after': '12' }
      )
    );

    const error = await lookupAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppointmentApiError);
    if (error instanceof AppointmentApiError) {
      expect(error.status).toBe(429);
      expect(error.retryAfterSeconds).toBe(12);
      expect(error.message).toContain('12 giây');
      expect(resolveAppointmentErrorMessage(error)).toContain('12 giây');
    }
  });

  it('maps network failures and malformed success payloads to recovery messages', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValueOnce(new Error('offline'));

    const networkError = await lookupAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    }).catch((caught: unknown) => caught);

    expect(resolveAppointmentErrorMessage(networkError)).toBe(APPOINTMENT_CONNECTION_ERROR_MESSAGE);

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { appointment: {} } }));

    const malformed = await lookupAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    }).catch((caught: unknown) => caught);

    expect(malformed).toBeInstanceOf(AppointmentApiError);
    if (malformed instanceof AppointmentApiError) {
      expect(malformed.status).toBe(502);
      expect(malformed.message).toBe(APPOINTMENT_RESPONSE_ERROR_MESSAGE);
    }

    expect(resolveAppointmentErrorMessage(new Error('unexpected'))).toBe(
      APPOINTMENT_CONNECTION_ERROR_MESSAGE
    );
  });

  it('keeps field errors for inline form mapping', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'SYS_002',
          message: 'Thông tin tra cứu không hợp lệ.',
          data: { customerPhone: 'Số điện thoại phải gồm đúng 10 chữ số.' },
        },
        400
      )
    );

    const error = await lookupAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '123',
    }).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppointmentApiError);
    if (error instanceof AppointmentApiError) {
      expect(error.fieldErrors?.customerPhone).toBe('Số điện thoại phải gồm đúng 10 chữ số.');
    }
  });

  it('handles non-JSON responses, missing error copy, and malformed QR envelopes', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValueOnce(new Response('not-json', { status: 502 }));

    const nonJson = await lookupAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    }).catch((caught: unknown) => caught);

    expect(nonJson).toBeInstanceOf(AppointmentApiError);
    if (nonJson instanceof AppointmentApiError) {
      expect(nonJson.status).toBe(502);
      expect(nonJson.message).toBe(APPOINTMENT_RESPONSE_ERROR_MESSAGE);
    }

    jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: false }, 404, { 'retry-after': 'later' }));

    const missingCopy = await lookupAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      customerPhone: '0912345678',
    }).catch((caught: unknown) => caught);

    expect(missingCopy).toBeInstanceOf(AppointmentApiError);
    if (missingCopy instanceof AppointmentApiError) {
      expect(missingCopy.status).toBe(404);
      expect(missingCopy.message).toBe(APPOINTMENT_RESPONSE_ERROR_MESSAGE);
      expect(missingCopy.retryAfterSeconds).toBeUndefined();
    }

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(jsonResponse({ success: true, data: {} }));

    const malformedQr = await revealAppointmentQr({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
    }).catch((caught: unknown) => caught);

    expect(malformedQr).toBeInstanceOf(AppointmentApiError);
    if (malformedQr instanceof AppointmentApiError) {
      expect(malformedQr.status).toBe(502);
    }
  });

  it('cancels an appointment via POST .../cancel and parses APPT_007 / delegated_manage metadata', async () => {
    const cancelled = {
      ...confirmationData.appointment,
      status: 'CANCELLED' as const,
      canModify: false,
    };
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { appointment: cancelled } }));

    const result = await cancelAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      cancellationReason: 'Bận đột xuất',
    });

    expect(result).toEqual(cancelled);
    const [url, init] = fetchSpy.mock.calls[0] ?? [];
    expect(url).toBe('/api/public/pk-alpha/appointments/APT-20261211-0007/cancel');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ cancellationReason: 'Bận đột xuất' }));

    jest.spyOn(global, 'fetch').mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          errorCode: 'APPT_007',
          message: 'Đã quá thời hạn thay đổi lịch hẹn (trước giờ hẹn ít nhất 3 giờ).',
          cancellationDeadlineHours: 3,
        },
        400
      )
    );

    const err = await cancelAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
    }).catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(AppointmentApiError);
    if (err instanceof AppointmentApiError) {
      expect(err.errorCode).toBe('APPT_007');
      expect(err.cancellationDeadlineHours).toBe(3);
    }
    expect(formatDeadlineExceededMessage(3)).toContain('3 giờ');
  });

  it('reschedules an appointment via PUT .../reschedule preserving, replacing, or clearing Service Point', async () => {
    const rescheduled = {
      ...confirmationData.appointment,
      workDate: '2026-01-15',
      slotStart: '10:00',
      slotEnd: '10:30',
    };
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { appointment: rescheduled } }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { appointment: rescheduled } }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { appointment: rescheduled } }));

    await rescheduleAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      newSlotId: 'slot-2',
    });
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(
      '/api/public/pk-alpha/appointments/APT-20261211-0007/reschedule'
    );
    expect(fetchSpy.mock.calls[0]?.[1]?.method).toBe('PUT');
    expect(fetchSpy.mock.calls[0]?.[1]?.body).toBe(JSON.stringify({ newSlotId: 'slot-2' }));

    await rescheduleAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      newSlotId: 'slot-3',
      requestedProviderId: 'staff-minh',
    });
    expect(fetchSpy.mock.calls[1]?.[1]?.body).toBe(
      JSON.stringify({ newSlotId: 'slot-3', requestedProviderId: 'staff-minh' })
    );

    await rescheduleAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      newSlotId: 'slot-4',
      clearRequestedProvider: true,
    });
    expect(fetchSpy.mock.calls[2]?.[1]?.body).toBe(
      JSON.stringify({ newSlotId: 'slot-4', clearRequestedProvider: true })
    );
  });

  it('forwards X-NextTurn-Widget-Session and X-NextTurn-Lookup-Attestation across confirmation, QR reveal, cancel, and reschedule', async () => {
    setWidgetClosureToken('pk-alpha', 'v1.widget.closure');
    setWidgetLookupAttestation('pk-alpha', 'APT-20261211-0007', 'v1.lookup.attestation');

    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ success: true, data: confirmationData }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { qrToken: 'qr-w' } }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: { appointment: { ...confirmationData.appointment, status: 'CANCELLED' } },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { appointment: confirmationData.appointment } })
      );

    await fetchAppointmentConfirmation({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
    });
    await revealAppointmentQr({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
    });
    await cancelAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
    });
    await rescheduleAppointment({
      tenantSlug: 'pk-alpha',
      appointmentCode: 'APT-20261211-0007',
      newSlotId: 'slot-2',
    });

    for (const call of fetchSpy.mock.calls) {
      const headers = new Headers(call[1]?.headers);
      expect(headers.get('X-NextTurn-Widget-Session')).toBe('v1.widget.closure');
      expect(headers.get('X-NextTurn-Lookup-Attestation')).toBe('v1.lookup.attestation');
    }
    clearWidgetClosureToken('pk-alpha');
  });
});
