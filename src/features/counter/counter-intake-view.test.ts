import type { CounterReceptionPoint } from './counter-intake.schema';
import {
  buildDeskAppointmentPayload,
  buildTicketRecoveryHref,
  canImmediateIntakeAppointment,
  filterCounterAppointments,
  filterTodayCounterAppointments,
  findMatchingAppointmentByInput,
  isCounterConcurrencyConflict,
  isLikelyAppointmentQrToken,
  listEligibleReassignmentServicePoints,
  normalizeAppointmentStatusFilter,
  readCounterIntakeError,
  readIntakeErrorMetaString,
  resolveActiveReceptionPoint,
  resolveAppointedServicePointAvailability,
  resolveAppointmentCheckInBlockReason,
  resolveLateCheckInServiceId,
  resolveWalkInServiceId,
  selectActiveReceptionPoints,
} from './counter-intake-view';
import type { CounterReservationEvaluation } from './counter-appointment-reservation';
import type { CounterAppointment, CounterServicePointLoad } from './counter-snapshot.schema';

function makePoint(overrides: Partial<CounterReceptionPoint> = {}): CounterReceptionPoint {
  return {
    id: 'rp-1',
    pointCode: 'LOBBY-01',
    pointName: 'Sảnh chính',
    locationLabel: 'Tầng 1',
    serviceId: null,
    serviceCode: null,
    serviceName: null,
    qrMode: 'DYNAMIC',
    rotationSeconds: 60,
    status: 'ACTIVE',
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeAppointment(overrides: Partial<CounterAppointment> = {}): CounterAppointment {
  return {
    id: 'apt-1',
    appointmentCode: 'APT-20261220-0001',
    tenantCode: 'pk-alpha',
    tenantName: 'Phòng khám Alpha',
    userId: 'u-1',
    serviceId: 'svc-1',
    serviceCode: 'SVC-0001',
    serviceName: 'Khám tổng quát',
    slotId: 'slot-1',
    workDate: '2026-12-20',
    slotStart: '09:00:00',
    slotEnd: '09:30:00',
    customerName: 'Nguyễn Văn A',
    customerPhone: '0901234567',
    customerEmail: 'a@example.com',
    notes: null,
    cancellationReason: null,
    requestedProviderId: null,
    requestedProviderCode: null,
    requestedProviderName: null,
    qrToken: null,
    status: 'CONFIRMED',
    canModify: true,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe('counter-intake-view', () => {
  it('reads structured intake errors and metadata safely', () => {
    expect(readCounterIntakeError(null)).toBeNull();
    expect(readCounterIntakeError('boom')).toBeNull();
    expect(readCounterIntakeError({})).toBeNull();

    expect(
      readCounterIntakeError({
        status: 400,
        errorCode: 'TICKET_012',
        message: 'Sớm quá',
        fieldErrors: { appointmentId: 'Sai mã', ignored: 5 },
        meta: { slotStart: '09:00:00' },
      })
    ).toEqual({
      status: 400,
      errorCode: 'TICKET_012',
      message: 'Sớm quá',
      fieldErrors: { appointmentId: 'Sai mã' },
      meta: { slotStart: '09:00:00' },
    });

    expect(readCounterIntakeError({ errorCode: 'X_1', fieldErrors: { a: 1 } })).toEqual({
      errorCode: 'X_1',
    });
    expect(readCounterIntakeError({ message: 'Chỉ có message' })).toEqual({
      message: 'Chỉ có message',
    });

    expect(readIntakeErrorMetaString(undefined, 'slotStart')).toBeNull();
    expect(readIntakeErrorMetaString({ slotStart: 5 }, 'slotStart')).toBeNull();
    expect(readIntakeErrorMetaString({ slotStart: '  ' }, 'slotStart')).toBeNull();
    expect(readIntakeErrorMetaString({ slotStart: ' 09:00 ' }, 'slotStart')).toBe('09:00');
  });

  it('selects active Reception Points and resolves remembered ids', () => {
    const active = makePoint({ id: 'rp-active' });
    const inactive = makePoint({ id: 'rp-inactive', status: 'INACTIVE' });
    expect(selectActiveReceptionPoints([active, inactive])).toEqual([active]);

    expect(resolveActiveReceptionPoint(null, [active, inactive])).toBeNull();
    expect(resolveActiveReceptionPoint('rp-missing', [active, inactive])).toBeNull();
    expect(resolveActiveReceptionPoint('rp-inactive', [active, inactive])).toBeNull();
    expect(resolveActiveReceptionPoint('rp-active', [active, inactive])).toEqual(active);
  });

  it('resolves the late TICKET_013 walk-in Service from meta or the matching Appointment', () => {
    const appointment = makeAppointment({
      id: 'apt-2',
      appointmentCode: 'APT-20261220-0002',
      serviceId: ' svc-2 ',
    });

    expect(
      resolveLateCheckInServiceId(' svc-meta ', { appointmentId: 'apt-2' }, [appointment])
    ).toBe('svc-meta');
    expect(resolveLateCheckInServiceId(null, { appointmentId: 'apt-2' }, [appointment])).toBe(
      'svc-2'
    );
    expect(
      resolveLateCheckInServiceId(null, { appointmentId: 'APT-20261220-0002' }, [appointment])
    ).toBe('svc-2');
    expect(resolveLateCheckInServiceId(null, { qrToken: 'signed.qr' }, [appointment])).toBeNull();
    expect(
      resolveLateCheckInServiceId(null, { appointmentId: 'missing' }, [appointment])
    ).toBeNull();
    expect(
      resolveLateCheckInServiceId(null, { appointmentId: 'apt-no-service' }, [
        makeAppointment({ id: 'apt-no-service', serviceId: null }),
      ])
    ).toBeNull();
    expect(resolveLateCheckInServiceId('   ', null, [])).toBeNull();
  });

  it('builds Appointment desk payloads from codes and QR tokens', () => {
    expect(isLikelyAppointmentQrToken('APT-20261220-0001')).toBe(false);
    expect(isLikelyAppointmentQrToken('signed.qr.token')).toBe(true);
    expect(isLikelyAppointmentQrToken('x'.repeat(49))).toBe(true);

    expect(buildDeskAppointmentPayload('  APT-20261220-0001  ')).toEqual({
      appointmentId: 'APT-20261220-0001',
    });
    expect(buildDeskAppointmentPayload('token.payload.sig')).toEqual({
      qrToken: 'token.payload.sig',
    });
  });

  it('resolves effective Walk-in Service ids with Reception Point scope precedence', () => {
    const scoped = makePoint({ serviceId: ' svc-scoped ' });
    const unscoped = makePoint();
    expect(resolveWalkInServiceId(scoped, 'svc-selected')).toBe('svc-scoped');
    expect(resolveWalkInServiceId(unscoped, ' svc-selected ')).toBe('svc-selected');
    expect(resolveWalkInServiceId(unscoped, '   ')).toBeNull();
    expect(resolveWalkInServiceId(null, null)).toBeNull();
  });

  it('filters today’s Appointments and normalizes status filters', () => {
    const today = makeAppointment({ id: 'apt-today', workDate: '2026-12-20' });
    const paddedToday = makeAppointment({ id: 'apt-padded', workDate: ' 2026-12-20 ' });
    const otherDay = makeAppointment({ id: 'apt-other', workDate: '2026-12-21' });
    const noDate = makeAppointment({ id: 'apt-none', workDate: null });

    expect(
      filterTodayCounterAppointments([today, paddedToday, otherDay, noDate], '2026-12-20')
    ).toEqual([today, paddedToday]);
    expect(filterTodayCounterAppointments([today], '  ')).toEqual([]);

    expect(normalizeAppointmentStatusFilter(null)).toBe('ALL');
    expect(normalizeAppointmentStatusFilter('ALL')).toBe('ALL');
    expect(normalizeAppointmentStatusFilter('CONFIRMED')).toBe('CONFIRMED');
    expect(normalizeAppointmentStatusFilter('BOGUS')).toBe('ALL');
  });

  it('filters Appointments by query and status across code, name, phone, and Service', () => {
    const confirmed = makeAppointment({
      id: 'apt-1',
      appointmentCode: 'APT-20261220-0001',
      customerName: 'Nguyễn Văn A',
      customerPhone: '0901234567',
      serviceName: 'Khám tổng quát',
      status: 'CONFIRMED',
    });
    const cancelled = makeAppointment({
      id: 'apt-2',
      appointmentCode: 'APT-20261220-0002',
      customerName: 'Trần Thị B',
      customerPhone: '0912345678',
      serviceName: 'Tư vấn',
      status: 'CANCELLED',
    });
    const nameless = makeAppointment({
      id: 'apt-3',
      appointmentCode: 'APT-20261220-0003',
      customerName: null,
      customerPhone: null,
      serviceName: null,
      status: 'PENDING',
    });

    expect(
      filterCounterAppointments([confirmed, cancelled, nameless], { query: '', status: null })
    ).toHaveLength(3);
    expect(
      filterCounterAppointments([confirmed, cancelled, nameless], {
        query: null,
        status: 'CANCELLED',
      })
    ).toEqual([cancelled]);
    expect(
      filterCounterAppointments([confirmed, cancelled, nameless], { query: '0001', status: 'ALL' })
    ).toEqual([confirmed]);
    expect(
      filterCounterAppointments([confirmed, cancelled, nameless], {
        query: 'nguyễn',
        status: 'ALL',
      })
    ).toEqual([confirmed]);
    expect(
      filterCounterAppointments([confirmed, cancelled, nameless], { query: '0912', status: 'ALL' })
    ).toEqual([cancelled]);
    expect(
      filterCounterAppointments([confirmed, cancelled, nameless], {
        query: 'tư vấn',
        status: 'ALL',
      })
    ).toEqual([cancelled]);
    expect(
      filterCounterAppointments([confirmed, cancelled, nameless], { query: 'zzz', status: 'ALL' })
    ).toEqual([]);
    expect(
      filterCounterAppointments([confirmed, cancelled, nameless], { query: '', status: 'BOGUS' })
    ).toHaveLength(3);
  });

  it('explains one-click check-in eligibility under Reception Point Service scope', () => {
    const appointment = makeAppointment({ serviceId: 'svc-1' });
    const scopedMatch = makePoint({ serviceId: 'svc-1' });
    const scopedMismatch = makePoint({ serviceId: 'svc-2' });
    const unscoped = makePoint();

    expect(resolveAppointmentCheckInBlockReason(appointment, null)).toBe(
      'Chọn Điểm tiếp đón trước khi check-in.'
    );
    expect(
      resolveAppointmentCheckInBlockReason(makeAppointment({ status: 'CANCELLED' }), unscoped)
    ).toBe('Chỉ lịch hẹn đã xác nhận mới có thể check-in.');
    expect(resolveAppointmentCheckInBlockReason(appointment, scopedMismatch)).toBe(
      'Lịch hẹn không thuộc dịch vụ gắn với Điểm tiếp đón.'
    );
    expect(resolveAppointmentCheckInBlockReason(appointment, scopedMatch)).toBeNull();
    expect(resolveAppointmentCheckInBlockReason(appointment, unscoped)).toBeNull();
  });

  it('builds filtered Ticket recovery links for TICKET_015 duplicates', () => {
    expect(
      buildTicketRecoveryHref('pk alpha', { customerPhone: ' 0901234567 ', serviceId: ' svc 1 ' })
    ).toBe('/pk%20alpha/tickets/recover?customerPhone=0901234567&serviceId=svc+1');
    expect(buildTicketRecoveryHref('pk-alpha', { customerPhone: '0901234567' })).toBe(
      '/pk-alpha/tickets/recover?customerPhone=0901234567'
    );
    expect(buildTicketRecoveryHref('pk-alpha', {})).toBe('/pk-alpha/tickets/recover');
  });

  it('evaluates live availability of an appointed Service Point and ignores its own reservation lock', () => {
    const emptyEval: CounterReservationEvaluation = {
      todayWorkDate: '2026-12-20',
      reservationsByProviderId: {},
      commitmentsByProviderId: {},
    };
    const idleSp: CounterServicePointLoad = {
      staffId: 'sp-1',
      staffCode: 'SP-01',
      fullName: 'Bác sĩ Lan',
      busyServingCount: 0,
      servedCountToday: 2,
      available: true,
    };
    const busySp: CounterServicePointLoad = {
      staffId: 'sp-2',
      staffCode: 'SP-02',
      fullName: 'Bác sĩ Minh',
      busyServingCount: 1,
      servedCountToday: 4,
      available: false,
    };
    const unappointed = makeAppointment({ requestedProviderId: null });
    const appointedIdle = makeAppointment({
      id: 'apt-idle',
      requestedProviderId: 'sp-1',
      requestedProviderName: 'Bác sĩ Lan',
    });
    const appointedBusy = makeAppointment({
      id: 'apt-busy',
      requestedProviderId: 'sp-2',
      requestedProviderName: 'Bác sĩ Minh',
    });
    const appointedMissing = makeAppointment({
      id: 'apt-miss',
      requestedProviderId: 'sp-9',
      requestedProviderName: 'Phòng C302',
    });

    expect(
      resolveAppointedServicePointAvailability(unappointed, [idleSp], emptyEval, true).state
    ).toBe('none');
    expect(
      resolveAppointedServicePointAvailability(appointedIdle, [idleSp], emptyEval, false).state
    ).toBe('unknown');

    const ownReservationEval: CounterReservationEvaluation = {
      ...emptyEval,
      reservationsByProviderId: {
        'sp-1': {
          appointmentId: 'apt-idle',
          providerId: 'sp-1',
          slotStartMs: 1000,
          slotStartLabel: '09:00',
          windowStartMs: 0,
          windowEndMs: 2000,
        },
      },
    };
    const availIdle = resolveAppointedServicePointAvailability(
      appointedIdle,
      [idleSp],
      ownReservationEval,
      true
    );
    expect(availIdle.state).toBe('available');
    expect(availIdle.isAvailable).toBe(true);
    expect(availIdle.needsReassignment).toBe(false);

    const otherReservationEval: CounterReservationEvaluation = {
      ...emptyEval,
      reservationsByProviderId: {
        'sp-1': {
          appointmentId: 'apt-other',
          providerId: 'sp-1',
          slotStartMs: 1000,
          slotStartLabel: '09:15',
          windowStartMs: 0,
          windowEndMs: 2000,
        },
      },
    };
    const availReserved = resolveAppointedServicePointAvailability(
      appointedIdle,
      [idleSp],
      otherReservationEval,
      true
    );
    expect(availReserved.state).toBe('reserved');
    expect(availReserved.needsReassignment).toBe(true);
    expect(availReserved.reservationSlotLabel).toBe('09:15');

    const availBusy = resolveAppointedServicePointAvailability(
      appointedBusy,
      [busySp],
      emptyEval,
      true
    );
    expect(availBusy.state).toBe('busy');
    expect(availBusy.isAvailable).toBe(false);
    expect(availBusy.needsReassignment).toBe(true);

    const availMissing = resolveAppointedServicePointAvailability(
      appointedMissing,
      [idleSp, busySp],
      emptyEval,
      true
    );
    expect(availMissing.state).toBe('missing');
    expect(availMissing.isAvailable).toBe(false);
    expect(availMissing.needsReassignment).toBe(true);
  });

  it('lists eligible reassignment Service Points and checks Immediate Intake eligibility', () => {
    const emptyEval: CounterReservationEvaluation = {
      todayWorkDate: '2026-12-20',
      reservationsByProviderId: {},
      commitmentsByProviderId: {},
    };
    const sp1: CounterServicePointLoad = {
      staffId: 'sp-1',
      staffCode: 'SP-01',
      fullName: 'Bác sĩ Lan',
      busyServingCount: 0,
      servedCountToday: 1,
      available: true,
    };
    const sp2: CounterServicePointLoad = {
      staffId: 'sp-2',
      staffCode: 'SP-02',
      fullName: 'Bác sĩ Minh',
      busyServingCount: 0,
      servedCountToday: 2,
      available: true,
    };
    const eligible = listEligibleReassignmentServicePoints([sp1, sp2], emptyEval, 'sp-1');
    expect(eligible.map((item) => item.providerId)).toEqual(['sp-2']);

    const point = makePoint();
    const appointed = makeAppointment({ requestedProviderId: 'sp-1' });
    const availOk = resolveAppointedServicePointAvailability(appointed, [sp1], emptyEval, true);
    const availMissing = resolveAppointedServicePointAvailability(
      appointed,
      [sp2],
      emptyEval,
      true
    );

    expect(canImmediateIntakeAppointment(appointed, availOk, eligible, point)).toEqual({
      eligible: true,
      reason: null,
      targetMode: 'appointed',
    });
    expect(canImmediateIntakeAppointment(appointed, availMissing, eligible, point).eligible).toBe(
      false
    );
    expect(
      canImmediateIntakeAppointment(
        makeAppointment({ requestedProviderId: null }),
        resolveAppointedServicePointAvailability(
          makeAppointment({ requestedProviderId: null }),
          [sp2],
          emptyEval,
          true
        ),
        eligible,
        point
      )
    ).toEqual({
      eligible: true,
      reason: null,
      targetMode: 'pool',
    });
    expect(
      canImmediateIntakeAppointment(
        makeAppointment({ requestedProviderId: null }),
        resolveAppointedServicePointAvailability(
          makeAppointment({ requestedProviderId: null }),
          [],
          emptyEval,
          true
        ),
        [],
        point,
        true
      ).eligible
    ).toBe(false);
    expect(
      canImmediateIntakeAppointment(
        appointed,
        resolveAppointedServicePointAvailability(appointed, [], emptyEval, false),
        [],
        point,
        false
      )
    ).toEqual({
      eligible: false,
      reason: 'Đang kiểm tra trạng thái Điểm phục vụ...',
      targetMode: null,
    });
    expect(
      canImmediateIntakeAppointment(
        makeAppointment({ requestedProviderId: null }),
        resolveAppointedServicePointAvailability(
          makeAppointment({ requestedProviderId: null }),
          [],
          emptyEval,
          false
        ),
        [],
        point,
        false
      )
    ).toEqual({
      eligible: false,
      reason: 'Đang kiểm tra trạng thái Điểm phục vụ...',
      targetMode: null,
    });
  });

  it('matches typed Appointment input and identifies concurrency conflicts', () => {
    const apt = makeAppointment({ id: 'apt-9', appointmentCode: 'APT-20261220-0009' });
    expect(findMatchingAppointmentByInput('apt-20261220-0009', [apt])).toBe(apt);
    expect(findMatchingAppointmentByInput('apt-9', [apt])).toBe(apt);
    expect(findMatchingAppointmentByInput('   ', [apt])).toBeNull();
    expect(findMatchingAppointmentByInput('MISSING', [apt])).toBeNull();

    for (const code of ['QUEUE_009', 'QUEUE_010', 'QUEUE_012', 'QUEUE_013', 'QUEUE_014']) {
      expect(isCounterConcurrencyConflict({ status: 409, errorCode: code })).toBe(true);
    }
    expect(isCounterConcurrencyConflict({ status: 409, errorCode: 'QUEUE_006' })).toBe(false);
    expect(isCounterConcurrencyConflict({ status: 409 })).toBe(false);
    expect(isCounterConcurrencyConflict({ status: 400, errorCode: 'SYS_002' })).toBe(false);
    expect(isCounterConcurrencyConflict(null)).toBe(false);
  });
});
