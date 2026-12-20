import type { CounterReceptionPoint } from './counter-intake.schema';
import {
  buildDeskAppointmentPayload,
  buildTicketRecoveryHref,
  filterCounterAppointments,
  filterTodayCounterAppointments,
  isAppointmentEligibleForReceptionPoint,
  isLikelyAppointmentQrToken,
  normalizeAppointmentStatusFilter,
  readCounterIntakeError,
  readIntakeErrorMetaString,
  resolveActiveReceptionPoint,
  resolveAppointmentCheckInBlockReason,
  resolveLateCheckInServiceId,
  resolveWalkInServiceId,
  selectActiveReceptionPoints,
  validateCounterWalkInPhone,
} from './counter-intake-view';
import type { CounterAppointment } from './counter-snapshot.schema';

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

  it('validates strict 10-digit phone input and blocks the placeholder', () => {
    expect(validateCounterWalkInPhone(' 0901234567 ')).toBeNull();
    expect(validateCounterWalkInPhone('')).toBe('Vui lòng nhập số điện thoại gồm đúng 10 chữ số.');
    expect(validateCounterWalkInPhone('12345')).toBe(
      'Vui lòng nhập số điện thoại gồm đúng 10 chữ số.'
    );
    expect(validateCounterWalkInPhone('0000000000')).toBe(
      'Vui lòng nhập số điện thoại thật gồm 10 chữ số (không dùng số giữ chỗ).'
    );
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

    expect(isAppointmentEligibleForReceptionPoint(appointment, scopedMatch)).toBe(true);
    expect(isAppointmentEligibleForReceptionPoint(appointment, scopedMismatch)).toBe(false);
    expect(isAppointmentEligibleForReceptionPoint(appointment, null)).toBe(false);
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
});
