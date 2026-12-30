import {
  buildCreatedAppointmentSummary,
  createAppointmentRequestSchema,
  servicePointDirectoryResponseSchema,
  timeSlotSchema,
} from './booking.schema';

describe('booking.schema', () => {
  it('validates service point directory without contact details', () => {
    const parsed = servicePointDirectoryResponseSchema.parse({
      servicePointSelectionMode: 'OPTIONAL',
      minLeadTimeHours: 2,
      maxAdvanceBookingDays: 14,
      cancellationDeadlineHours: 12,
      windowDates: ['2026-12-11', '2026-12-12'],
      servicePoints: [
        {
          id: 'sp-1',
          staffCode: 'STAFF-0001',
          fullName: 'Bác sĩ Lan',
          availableDates: ['2026-12-12'],
        },
      ],
    });

    expect(parsed.timeZone).toBe('UTC');
    expect(parsed.servicePoints[0]).toEqual({
      id: 'sp-1',
      staffCode: 'STAFF-0001',
      fullName: 'Bác sĩ Lan',
      availableDates: ['2026-12-12'],
    });
  });

  it('preserves additive availableServicePointIds and UTC slotStartAt/slotEndAt on time slots', () => {
    const withProviderIds = timeSlotSchema.parse({
      id: 'slot-1',
      serviceId: 'svc-1',
      serviceName: 'Khám tổng quát',
      workDate: '2026-12-12',
      slotStart: '09:00:00',
      slotEnd: '09:30:00',
      slotStartAt: '2026-12-12T17:00:00Z',
      slotEndAt: '2026-12-12T17:30:00Z',
      capacityPerSlot: 2,
      bookedCount: 1,
      availableCount: 1,
      status: 'AVAILABLE',
      availableServicePointIds: ['sp-1'],
    });
    expect(withProviderIds.availableServicePointIds).toEqual(['sp-1']);
    expect(withProviderIds.slotStartAt).toBe('2026-12-12T17:00:00Z');
    expect(withProviderIds.slotEndAt).toBe('2026-12-12T17:30:00Z');

    const withoutProviderIds = timeSlotSchema.parse({
      id: 'slot-2',
      serviceId: 'svc-1',
      serviceName: 'Khám tổng quát',
      workDate: '2026-12-12',
      slotStart: '09:30:00',
      slotEnd: '10:00:00',
      capacityPerSlot: 2,
      bookedCount: 0,
      availableCount: 2,
      status: 'AVAILABLE',
    });
    expect(withoutProviderIds.availableServicePointIds).toBeUndefined();
    expect(withoutProviderIds.slotStartAt).toBeUndefined();
    expect(withoutProviderIds.slotEndAt).toBeUndefined();
  });

  it('validates createAppointmentRequestSchema constraints and trims inputs', () => {
    const valid = createAppointmentRequestSchema.safeParse({
      slotId: 'slot-1',
      holdingToken: 'hold-tok-1',
      customerName: '  Nguyễn Văn An  ',
      customerPhone: '0901234567',
      customerEmail: '  An@Example.VN ',
      notes: '  Khám buổi sáng  ',
      requestedProviderId: 'sp-1',
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.customerName).toBe('Nguyễn Văn An');
      expect(valid.data.customerEmail).toBe('an@example.vn');
      expect(valid.data.notes).toBe('Khám buổi sáng');
    }

    const badPhone = createAppointmentRequestSchema.safeParse({
      slotId: 'slot-1',
      holdingToken: 'hold-tok-1',
      customerName: 'Nguyễn Văn An',
      customerPhone: '12345',
      customerEmail: 'an@example.vn',
    });
    expect(badPhone.success).toBe(false);

    const longNotes = createAppointmentRequestSchema.safeParse({
      slotId: 'slot-1',
      holdingToken: 'hold-tok-1',
      customerName: 'Nguyễn Văn An',
      customerPhone: '0901234567',
      customerEmail: 'an@example.vn',
      notes: 'a'.repeat(256),
    });
    expect(longNotes.success).toBe(false);
  });

  it('strips id, appointmentId, userId, qrToken, and raw phone/email from CreatedAppointmentSummary', () => {
    const summary = buildCreatedAppointmentSummary(
      {
        id: 'internal-uuid-should-not-leak',
        appointmentCode: 'APT-20261212-0001',
        tenantCode: 'pk-alpha',
        tenantName: 'Phòng khám Alpha',
        userId: 'user-uuid-should-not-leak',
        serviceId: 'svc-1',
        serviceCode: 'SVC-001',
        serviceName: 'Khám tổng quát',
        slotId: 'slot-1',
        workDate: '2026-12-12',
        slotStart: '09:00:00',
        slotEnd: '09:30:00',
        customerName: 'Nguyễn Văn An',
        customerPhone: '0901234567',
        customerEmail: 'an@example.vn',
        qrToken: 'qr-secret-should-not-leak',
        requestedProviderId: 'sp-1',
        requestedProviderCode: 'STAFF-001',
        requestedProviderName: 'Bác sĩ Lan',
        status: 'CONFIRMED',
        canModify: true,
        createdAt: '2026-12-11T10:00:00Z',
      },
      'self'
    );

    expect(summary).toEqual({
      appointmentCode: 'APT-20261212-0001',
      tenantCode: 'pk-alpha',
      tenantName: 'Phòng khám Alpha',
      serviceId: 'svc-1',
      serviceCode: 'SVC-001',
      serviceName: 'Khám tổng quát',
      slotId: 'slot-1',
      workDate: '2026-12-12',
      slotStart: '09:00:00',
      slotEnd: '09:30:00',
      customerName: 'Nguyễn Văn An',
      customerPhoneMasked: '090****567',
      requestedProviderId: 'sp-1',
      requestedProviderCode: 'STAFF-001',
      requestedProviderName: 'Bác sĩ Lan',
      status: 'CONFIRMED',
      canModify: true,
      createdAt: '2026-12-11T10:00:00Z',
      bookedFor: 'self',
    });
    expect(JSON.stringify(summary)).not.toContain('internal-uuid-should-not-leak');
    expect(JSON.stringify(summary)).not.toContain('user-uuid-should-not-leak');
    expect(JSON.stringify(summary)).not.toContain('qr-secret-should-not-leak');
    expect(JSON.stringify(summary)).not.toContain('0901234567');
    expect(JSON.stringify(summary)).not.toContain('an@example.vn');
  });
});
