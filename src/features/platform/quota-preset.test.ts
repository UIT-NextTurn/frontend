import {
  ENTERPRISE_QUOTA_PRESET,
  formatQuotaLimit,
  normalizeTenantQuotas,
  validateQuotaInputs,
} from './quota-preset';

describe('quota-preset', () => {
  it('freezes ENTERPRISE_QUOTA_PRESET with 200 / 10000 / 100 / 25000', () => {
    expect(Object.isFrozen(ENTERPRISE_QUOTA_PRESET)).toBe(true);
    expect(ENTERPRISE_QUOTA_PRESET).toEqual({
      maxStaffs: 200,
      dailyTicketQuota: 10000,
      maxServices: 100,
      maxAppointments: 25000,
    });
  });

  it('normalizes omitted or partial quotas to a complete TenantQuotaDto and preserves invalid inputs for validation', () => {
    expect(normalizeTenantQuotas(undefined)).toEqual(ENTERPRISE_QUOTA_PRESET);
    expect(normalizeTenantQuotas({ maxStaffs: 50, maxServices: -1 })).toEqual({
      maxStaffs: 50,
      dailyTicketQuota: 10000,
      maxServices: -1,
      maxAppointments: 25000,
    });
    expect(validateQuotaInputs(normalizeTenantQuotas({ maxStaffs: 10.7 })).ok).toBe(false);
    expect(validateQuotaInputs(normalizeTenantQuotas({ maxStaffs: 'abc' })).ok).toBe(false);
  });

  it('validates maxStaffs >= 1 (rejecting -1) and allows >= 1 or -1 for the other three fields', () => {
    expect(
      validateQuotaInputs({
        maxStaffs: 10,
        dailyTicketQuota: -1,
        maxServices: -1,
        maxAppointments: 500,
      })
    ).toEqual({
      ok: true,
      data: {
        maxStaffs: 10,
        dailyTicketQuota: -1,
        maxServices: -1,
        maxAppointments: 500,
      },
    });

    const invalid = validateQuotaInputs({
      maxStaffs: -1,
      dailyTicketQuota: 0,
      maxServices: -2,
      maxAppointments: 1.5,
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(Object.keys(invalid.fieldErrors)).toEqual([
        'maxStaffs',
        'dailyTicketQuota',
        'maxServices',
        'maxAppointments',
      ]);
    }
  });

  it('formats quota limits cleanly for read-only cells', () => {
    expect(formatQuotaLimit(-1)).toBe('Không giới hạn');
    expect(formatQuotaLimit(null)).toBe('-');
    expect(formatQuotaLimit(200)).toBe('200');
  });
});
