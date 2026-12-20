import {
  COUNTER_APPOINTMENT_STATUS_LABELS,
  counterAppointmentCancelRequestSchema,
  counterAppointmentRescheduleRequestSchema,
  counterIntakeAppointmentRequestSchema,
  counterIntakeWalkInRequestSchema,
  receptionPointSchema,
  receptionQrSchema,
} from './counter-intake.schema';

const basePoint = {
  id: 'rp-1',
  pointCode: 'LOBBY-01',
  pointName: 'Sảnh chính',
  qrMode: 'DYNAMIC',
  status: 'ACTIVE',
};

const baseQr = {
  receptionPointId: 'rp-1',
  pointCode: 'LOBBY-01',
  pointName: 'Sảnh chính',
  qrMode: 'DYNAMIC',
  qrToken: 'token-1',
  checkInUrl: '/check-in?token=token-1',
};

describe('counter-intake.schema', () => {
  it('parses Reception Point summaries and normalizes nullish fields', () => {
    const parsed = receptionPointSchema.parse({
      ...basePoint,
      locationLabel: null,
      rotationSeconds: 60,
    });
    expect(parsed).toMatchObject({
      id: 'rp-1',
      pointName: 'Sảnh chính',
      locationLabel: null,
      serviceId: null,
      serviceName: null,
      rotationSeconds: 60,
      createdAt: null,
      updatedAt: null,
    });
    expect(receptionPointSchema.safeParse({ ...basePoint, status: 'BOGUS' }).success).toBe(false);
    expect(receptionPointSchema.safeParse({ ...basePoint, id: '' }).success).toBe(false);
  });

  it('parses Reception QR payloads and requires a non-empty qrToken', () => {
    const parsed = receptionQrSchema.parse({ ...baseQr, serviceId: 'svc-1', remainingSeconds: 42 });
    expect(parsed.serviceId).toBe('svc-1');
    expect(parsed.remainingSeconds).toBe(42);
    expect(parsed.tenantCode).toBeNull();
    expect(receptionQrSchema.safeParse({ ...baseQr, qrToken: '' }).success).toBe(false);
    expect(receptionQrSchema.safeParse({ ...baseQr, checkInUrl: '' }).success).toBe(false);
  });

  it('validates Appointment desk check-in requests with either appointmentId or qrToken', () => {
    const byCode = counterIntakeAppointmentRequestSchema.parse({
      receptionPointId: ' rp-1 ',
      appointmentId: ' APT-20261220-0001 ',
      ignored: true,
    });
    expect(byCode).toEqual({ receptionPointId: 'rp-1', appointmentId: 'APT-20261220-0001' });

    const byQr = counterIntakeAppointmentRequestSchema.parse({
      receptionPointId: 'rp-1',
      qrToken: ' qr-token-1 ',
    });
    expect(byQr.qrToken).toBe('qr-token-1');
    expect(byQr.appointmentId).toBeUndefined();

    const missing = counterIntakeAppointmentRequestSchema.safeParse({
      receptionPointId: 'rp-1',
      appointmentId: '   ',
      qrToken: '',
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.issues[0]?.path[0]).toBe('appointmentId');
      expect(missing.error.issues[0]?.message).toContain('mã lịch hẹn');
    }

    expect(
      counterIntakeAppointmentRequestSchema.safeParse({
        receptionPointId: 'rp-1',
        appointmentId: 'x'.repeat(121),
      }).success
    ).toBe(false);
    expect(
      counterIntakeAppointmentRequestSchema.safeParse({
        receptionPointId: '',
        appointmentId: 'APT-1',
      }).success
    ).toBe(false);
  });

  it('enforces the strict 10-digit phone and blocks the placeholder on Walk-in requests', () => {
    const parsed = counterIntakeWalkInRequestSchema.parse({
      receptionPointId: ' rp-1 ',
      serviceId: ' svc-1 ',
      customerPhone: ' 0901234567 ',
      customerName: ' Nguyễn Văn A ',
      receptionQrToken: 'ignored-client-token',
    });
    expect(parsed).toEqual({
      receptionPointId: 'rp-1',
      serviceId: 'svc-1',
      customerPhone: '0901234567',
      customerName: 'Nguyễn Văn A',
    });

    for (const phone of ['', '123456789', '09012345678', '09012345ab', '0000000000']) {
      const result = counterIntakeWalkInRequestSchema.safeParse({
        receptionPointId: 'rp-1',
        serviceId: 'svc-1',
        customerPhone: phone,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.path[0] === 'customerPhone')).toBe(true);
      }
    }

    expect(
      counterIntakeWalkInRequestSchema.safeParse({
        receptionPointId: 'rp-1',
        customerPhone: '0901234567',
      }).success
    ).toBe(true);
    expect(
      counterIntakeWalkInRequestSchema.safeParse({
        receptionPointId: 'rp-1',
        serviceId: '  ',
        customerPhone: '0901234567',
      }).success
    ).toBe(false);
    expect(
      counterIntakeWalkInRequestSchema.safeParse({
        receptionPointId: 'rp-1',
        serviceId: 'svc-1',
        customerPhone: '0901234567',
        customerName: 'x'.repeat(151),
      }).success
    ).toBe(false);
  });

  it('validates Appointment Cancel and Reschedule request schemas', () => {
    expect(counterAppointmentCancelRequestSchema.parse({})).toEqual({
      cancellationReason: '',
      customerPhone: undefined,
    });
    expect(
      counterAppointmentCancelRequestSchema.parse({
        cancellationReason: '  Bận  ',
        customerPhone: ' 0901234567 ',
      })
    ).toEqual({ cancellationReason: 'Bận', customerPhone: '0901234567' });
    expect(
      counterAppointmentCancelRequestSchema.safeParse({ cancellationReason: 'x'.repeat(501) })
        .success
    ).toBe(false);
    expect(
      counterAppointmentCancelRequestSchema.safeParse({ customerPhone: 'x'.repeat(21) }).success
    ).toBe(false);

    const reschedule = counterAppointmentRescheduleRequestSchema.parse({
      newSlotId: ' slot-2 ',
      holdingToken: ' hold-1 ',
      customerPhone: '0901234567',
    });
    expect(reschedule).toEqual({
      newSlotId: 'slot-2',
      holdingToken: 'hold-1',
      customerPhone: '0901234567',
    });
    expect(
      counterAppointmentRescheduleRequestSchema.parse({
        newSlotId: 'slot-2',
        holdingToken: '',
        customerPhone: ' ',
      })
    ).toEqual({ newSlotId: 'slot-2', holdingToken: undefined, customerPhone: undefined });
    expect(counterAppointmentRescheduleRequestSchema.safeParse({ newSlotId: '   ' }).success).toBe(
      false
    );
  });

  it('exposes Vietnamese labels for all Appointment statuses', () => {
    expect(COUNTER_APPOINTMENT_STATUS_LABELS).toEqual({
      PENDING: 'Chờ xác nhận',
      CONFIRMED: 'Đã xác nhận',
      CHECKED_IN: 'Đã check-in',
      COMPLETED: 'Hoàn thành',
      CANCELLED: 'Đã hủy',
      NO_SHOW: 'Vắng mặt',
    });
  });
});
