import {
  callNextRequestSchema,
  immediateIntakeAppointmentRequestSchema,
  immediateIntakeTicketRequestSchema,
  reassignAppointmentProviderRequestSchema,
  reassignTicketProviderRequestSchema,
  serveTicketRequestSchema,
  ticketTransitionRequestSchema,
} from './counter-transition.schema';

describe('counter transition payload schemas', () => {
  it('accepts valid call-next payloads, trims fields, and drops unknown keys', () => {
    const parsed = callNextRequestSchema.parse({
      serviceId: '  svc-1  ',
      counterStaffId: ' staff-1 ',
      counterLabel: '  Quầy 02  ',
      expectedVersion: 99,
    });

    expect(parsed).toEqual({
      serviceId: 'svc-1',
      counterStaffId: 'staff-1',
      counterLabel: 'Quầy 02',
    });
  });

  it('rejects blank serviceId and overlong counter labels', () => {
    expect(callNextRequestSchema.safeParse({ serviceId: '   ' }).success).toBe(false);
    expect(
      callNextRequestSchema.safeParse({ serviceId: 'svc-1', counterLabel: 'x'.repeat(51) }).success
    ).toBe(false);
    expect(callNextRequestSchema.safeParse(null).success).toBe(false);
  });

  it('accepts ticket transition fields and rejects invalid versions', () => {
    expect(
      ticketTransitionRequestSchema.parse({
        expectedVersion: 3,
        counterLabel: ' Phòng 201 ',
      })
    ).toEqual({ expectedVersion: 3, counterLabel: 'Phòng 201' });

    expect(ticketTransitionRequestSchema.parse({})).toEqual({});
    expect(ticketTransitionRequestSchema.safeParse({ expectedVersion: -1 }).success).toBe(false);
    expect(ticketTransitionRequestSchema.safeParse({ expectedVersion: 1.5 }).success).toBe(false);
    expect(ticketTransitionRequestSchema.safeParse({ expectedVersion: '2' }).success).toBe(false);
  });

  it('accepts serve fields with optional providerId and expectedVersion', () => {
    expect(
      serveTicketRequestSchema.parse({
        providerId: ' provider-1 ',
        expectedVersion: 4,
        counterLabel: 'ignored',
      })
    ).toEqual({ providerId: 'provider-1', expectedVersion: 4 });

    expect(serveTicketRequestSchema.parse({})).toEqual({});
    expect(serveTicketRequestSchema.safeParse({ providerId: '  ' }).success).toBe(false);
    expect(serveTicketRequestSchema.safeParse({ providerId: 'p'.repeat(101) }).success).toBe(false);
  });
});

describe('consensual Service Point reassignment payload schemas', () => {
  it('accepts a Queue Ticket reassignment to a specific Service Point with reason and version', () => {
    const parsed = reassignTicketProviderRequestSchema.parse({
      providerId: ' sp-1 ',
      autoRoute: false,
      reason: ' Điểm phục vụ đang bận ',
      expectedVersion: 2,
      unknownField: 'dropped',
    });

    expect(parsed).toEqual({
      providerId: 'sp-1',
      autoRoute: false,
      reason: 'Điểm phục vụ đang bận',
      expectedVersion: 2,
    });
  });

  it('accepts pooled auto-routing without an explicit Service Point', () => {
    expect(reassignTicketProviderRequestSchema.parse({ autoRoute: true })).toEqual({
      autoRoute: true,
    });
    expect(reassignAppointmentProviderRequestSchema.parse({ autoRoute: true })).toEqual({
      autoRoute: true,
    });
  });

  it('treats a blank Service Point id as absent so auto-routing stays valid', () => {
    expect(
      reassignTicketProviderRequestSchema.parse({ providerId: '   ', autoRoute: true })
    ).toEqual({ providerId: undefined, autoRoute: true });
    expect(
      reassignAppointmentProviderRequestSchema.parse({ providerId: '   ', autoRoute: true })
    ).toEqual({ providerId: undefined, autoRoute: true });
  });

  it.each([
    { kind: 'ticket', schema: reassignTicketProviderRequestSchema },
    { kind: 'appointment', schema: reassignAppointmentProviderRequestSchema },
  ])('rejects $kind reassignment with neither target nor auto-route', ({ schema }) => {
    const parsed = schema.safeParse({});

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.path).toEqual(['providerId']);
      expect(parsed.error.issues[0]?.message).toBe(
        'Vui lòng chọn Điểm phục vụ thay thế hoặc bật Tự động cân bằng.'
      );
    }
  });

  it.each([
    { kind: 'ticket', schema: reassignTicketProviderRequestSchema },
    { kind: 'appointment', schema: reassignAppointmentProviderRequestSchema },
  ])('rejects $kind reassignment that combines a target and auto-route', ({ schema }) => {
    const parsed = schema.safeParse({ providerId: 'sp-1', autoRoute: true });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.path).toEqual(['providerId']);
      expect(parsed.error.issues[0]?.message).toBe(
        'Không thể vừa chọn Điểm phục vụ thay thế vừa bật Tự động cân bằng.'
      );
    }
  });

  it('rejects an overlong reassignment reason and invalid versions', () => {
    expect(
      reassignTicketProviderRequestSchema.safeParse({
        providerId: 'sp-1',
        reason: 'x'.repeat(501),
      }).success
    ).toBe(false);
    expect(
      reassignTicketProviderRequestSchema.safeParse({
        providerId: 'sp-1',
        expectedVersion: -1,
      }).success
    ).toBe(false);
  });

  it('never forwards expectedVersion for Appointment reassignment', () => {
    expect(
      reassignAppointmentProviderRequestSchema.parse({ providerId: 'sp-1', expectedVersion: 7 })
    ).toEqual({ providerId: 'sp-1' });
  });
});

describe('immediate intake payload schemas', () => {
  it('accepts a Queue Ticket immediate intake selection with optimistic version', () => {
    expect(
      immediateIntakeTicketRequestSchema.parse({
        providerId: ' sp-1 ',
        reason: ' Khách đến đúng giờ ',
        counterLabel: ' Quầy 01 ',
        expectedVersion: 5,
        appointmentId: 'ignored',
      })
    ).toEqual({
      providerId: 'sp-1',
      reason: 'Khách đến đúng giờ',
      counterLabel: 'Quầy 01',
      expectedVersion: 5,
    });
  });

  it('accepts an empty Queue Ticket immediate intake payload for pooled auto-routing', () => {
    expect(immediateIntakeTicketRequestSchema.parse({})).toEqual({});
  });

  it('requires appointmentId or qrToken for Appointment immediate intake', () => {
    const missing = immediateIntakeAppointmentRequestSchema.safeParse({ autoRoute: true });

    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.issues[0]?.path).toEqual(['appointmentId']);
      expect(missing.error.issues[0]?.message).toBe(
        'Vui lòng nhập mã lịch hẹn hoặc mã QR lịch hẹn.'
      );
    }

    expect(
      immediateIntakeAppointmentRequestSchema.parse({
        qrToken: ' qr-1 ',
        receptionPointId: ' rp-1 ',
        receptionQrToken: ' reception-qr-1 ',
      })
    ).toEqual({
      qrToken: 'qr-1',
      receptionPointId: 'rp-1',
      receptionQrToken: 'reception-qr-1',
    });
  });

  it('rejects Appointment immediate intake that combines a target and auto-route', () => {
    expect(
      immediateIntakeAppointmentRequestSchema.safeParse({
        appointmentId: 'apt-1',
        providerId: 'sp-1',
        autoRoute: true,
      }).success
    ).toBe(false);
    expect(
      immediateIntakeTicketRequestSchema.safeParse({ providerId: 'sp-1', autoRoute: true }).success
    ).toBe(false);
  });

  it('rejects overlong immediate intake reasons and counter labels', () => {
    expect(immediateIntakeTicketRequestSchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(
      false
    );
    expect(
      immediateIntakeTicketRequestSchema.safeParse({ counterLabel: 'x'.repeat(51) }).success
    ).toBe(false);
  });
});
