import {
  ENTERPRISE_QUOTA_PRESET,
  formatQuotaLimit,
  normalizeTenantQuotas,
  tenantQuotaFormSchema,
  validateQuotaInputs,
} from './quota-preset';

const EXPECTED_FIELD_ERRORS = {
  maxStaffs: 'Hạn ngạch nhân sự phải là số nguyên lớn hơn hoặc bằng 1.',
  dailyTicketQuota: 'Hạn ngạch vé mỗi ngày phải là số nguyên >= 1 hoặc chọn Không giới hạn.',
  maxServices: 'Hạn ngạch dịch vụ phải là số nguyên >= 1 hoặc chọn Không giới hạn.',
  maxAppointments: 'Hạn ngạch lịch hẹn phải là số nguyên >= 1 hoặc chọn Không giới hạn.',
};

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

  it('normalizes omitted, null, non-object, or partial quotas to a complete TenantQuotaDto and preserves invalid inputs for validation', () => {
    expect(normalizeTenantQuotas(undefined)).toEqual(ENTERPRISE_QUOTA_PRESET);
    expect(normalizeTenantQuotas(null)).toEqual(ENTERPRISE_QUOTA_PRESET);
    expect(normalizeTenantQuotas('invalid' as unknown as Record<string, unknown>)).toEqual(
      ENTERPRISE_QUOTA_PRESET
    );
    expect(normalizeTenantQuotas([] as unknown as Record<string, unknown>)).toEqual(
      ENTERPRISE_QUOTA_PRESET
    );
    expect(
      normalizeTenantQuotas({
        maxStaffs: null,
        dailyTicketQuota: undefined,
        maxServices: -1,
        maxAppointments: null,
      })
    ).toEqual({
      maxStaffs: 200,
      dailyTicketQuota: 10000,
      maxServices: -1,
      maxAppointments: 25000,
    });
    expect(normalizeTenantQuotas({ maxStaffs: 50, maxServices: -1 })).toEqual({
      maxStaffs: 50,
      dailyTicketQuota: 10000,
      maxServices: -1,
      maxAppointments: 25000,
    });
    expect(validateQuotaInputs(normalizeTenantQuotas({ maxStaffs: 10.7 })).ok).toBe(false);
    expect(validateQuotaInputs(normalizeTenantQuotas({ maxStaffs: 'abc' })).ok).toBe(false);
  });

  it('validates maxStaffs >= 1 (rejecting -1) and allows >= 1 or -1 for the other three fields with exact Vietnamese messages', () => {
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
    expect(invalid).toEqual({
      ok: false,
      fieldErrors: EXPECTED_FIELD_ERRORS,
    });
    if (!invalid.ok) {
      expect(Object.keys(invalid.fieldErrors)).toEqual([
        'maxStaffs',
        'dailyTicketQuota',
        'maxServices',
        'maxAppointments',
      ]);
    }
  });

  it('rejects numeric strings, null fields, non-finite numbers, and non-object inputs with exact Vietnamese messages', () => {
    expect(
      validateQuotaInputs({
        maxStaffs: '10',
        dailyTicketQuota: '100',
        maxServices: '-1',
        maxAppointments: '250',
      })
    ).toEqual({
      ok: false,
      fieldErrors: EXPECTED_FIELD_ERRORS,
    });

    expect(
      validateQuotaInputs({
        maxStaffs: null,
        dailyTicketQuota: undefined,
        maxServices: Number.NaN,
        maxAppointments: Number.POSITIVE_INFINITY,
      })
    ).toEqual({
      ok: false,
      fieldErrors: EXPECTED_FIELD_ERRORS,
    });

    for (const nonObject of [null, undefined, '10', 42, true, []]) {
      expect(validateQuotaInputs(nonObject)).toEqual({
        ok: false,
        fieldErrors: EXPECTED_FIELD_ERRORS,
      });
    }
  });

  it('parses numeric strings in tenantQuotaFormSchema and preserves Vietnamese errors on invalid input', () => {
    expect(
      tenantQuotaFormSchema.safeParse({
        maxStaffs: ' 25 ',
        dailyTicketQuota: '-1',
        maxServices: 50,
        maxAppointments: '1000',
      })
    ).toEqual({
      success: true,
      data: {
        maxStaffs: 25,
        dailyTicketQuota: -1,
        maxServices: 50,
        maxAppointments: 1000,
      },
    });

    const failed = tenantQuotaFormSchema.safeParse({
      maxStaffs: '',
      dailyTicketQuota: 'abc',
      maxServices: '1.5',
      maxAppointments: '0',
    });
    expect(failed.success).toBe(false);
    if (!failed.success) {
      expect(failed.error.issues.map((issue) => issue.message)).toEqual([
        EXPECTED_FIELD_ERRORS.maxStaffs,
        EXPECTED_FIELD_ERRORS.dailyTicketQuota,
        EXPECTED_FIELD_ERRORS.maxServices,
        EXPECTED_FIELD_ERRORS.maxAppointments,
      ]);
    }
  });

  it('formats quota limits cleanly for read-only cells', () => {
    expect(formatQuotaLimit(-1)).toBe('Không giới hạn');
    expect(formatQuotaLimit(null)).toBe('-');
    expect(formatQuotaLimit(200)).toBe('200');
  });
});
