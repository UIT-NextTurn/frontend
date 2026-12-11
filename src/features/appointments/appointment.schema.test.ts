import {
  appointmentCodeSchema,
  computeCheckInWindow,
  customerPhoneSchema,
  formatAppointmentDate,
  formatSlotRange,
  maskCustomerPhone,
} from './appointment.schema';

describe('appointment schema', () => {
  it('normalizes Appointment codes to uppercase backend form', () => {
    const parsed = appointmentCodeSchema.safeParse('  apt-20261211-0007 ');
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toBe('APT-20261211-0007');
    }
  });

  it('rejects malformed Appointment codes', () => {
    for (const candidate of ['APT-2026-0007', 'APT-20261211-7', '20261211-0007', 'APTX']) {
      expect(appointmentCodeSchema.safeParse(candidate).success).toBe(false);
    }
  });

  it('normalizes the 10-digit claimed phone and rejects other shapes', () => {
    const parsed = customerPhoneSchema.safeParse(' 0912 345 678 ');
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toBe('0912345678');
    }

    expect(customerPhoneSchema.safeParse('091234567').success).toBe(false);
    expect(customerPhoneSchema.safeParse('09123456789').success).toBe(false);
    expect(customerPhoneSchema.safeParse('0912abc678').success).toBe(false);
  });

  it('masks every digit except the last four', () => {
    expect(maskCustomerPhone('0912345678')).toBe('**** 5678');
    expect(maskCustomerPhone('(091) 234-5678')).toBe('**** 5678');
  });

  it('computes the check-in window as 15 minutes before to 10 minutes after the slot start', () => {
    expect(computeCheckInWindow('08:15:00')).toEqual({ opensAt: '08:00', closesAt: '08:25' });
    expect(computeCheckInWindow('23:50')).toEqual({ opensAt: '23:35', closesAt: '00:00' });
    expect(computeCheckInWindow('00:05:00')).toEqual({ opensAt: '23:50', closesAt: '00:15' });
  });

  it('formats the work date as a Vietnamese weekday without timezone drift', () => {
    expect(formatAppointmentDate('2026-01-12')).toBe('Thứ hai, 12/01/2026');
    expect(formatAppointmentDate('2026-01-11')).toBe('Chủ nhật, 11/01/2026');
  });

  it('formats the slot range and trims backend seconds', () => {
    expect(formatSlotRange('08:00:00', '08:30:00')).toBe('08:00 - 08:30');
  });
});
