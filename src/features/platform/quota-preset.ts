export interface TenantQuotaDto {
  maxStaffs: number;
  dailyTicketQuota: number;
  maxServices: number;
  maxAppointments: number;
}

export type PartialTenantQuotaInput = Partial<{
  maxStaffs: number | null;
  dailyTicketQuota: number | null;
  maxServices: number | null;
  maxAppointments: number | null;
}>;

/**
 * Frozen product policy preset for **Standard Quota** (`Hạn ngạch chuẩn`,
 * ISS-009 §1). Replaces backend prototype defaults (`5 / 200 / 20 / 500`)
 * across both direct provisioning and self-registration approval.
 */
export const ENTERPRISE_QUOTA_PRESET: Readonly<TenantQuotaDto> = Object.freeze({
  maxStaffs: 200,
  dailyTicketQuota: 10000,
  maxServices: 100,
  maxAppointments: 25000,
});

export type QuotaValidationResult =
  { ok: true; data: TenantQuotaDto } | { ok: false; fieldErrors: Record<string, string> };

/**
 * Normalizes any optional or partial quota payload into a complete
 * `TenantQuotaDto`, filling omitted fields from `ENTERPRISE_QUOTA_PRESET` so a
 * partial object never reaches the backend.
 */
export function normalizeTenantQuotas(input?: PartialTenantQuotaInput | null): TenantQuotaDto {
  return {
    maxStaffs:
      typeof input?.maxStaffs === 'number' && Number.isFinite(input.maxStaffs)
        ? Math.trunc(input.maxStaffs)
        : ENTERPRISE_QUOTA_PRESET.maxStaffs,
    dailyTicketQuota:
      typeof input?.dailyTicketQuota === 'number' && Number.isFinite(input.dailyTicketQuota)
        ? Math.trunc(input.dailyTicketQuota)
        : ENTERPRISE_QUOTA_PRESET.dailyTicketQuota,
    maxServices:
      typeof input?.maxServices === 'number' && Number.isFinite(input.maxServices)
        ? Math.trunc(input.maxServices)
        : ENTERPRISE_QUOTA_PRESET.maxServices,
    maxAppointments:
      typeof input?.maxAppointments === 'number' && Number.isFinite(input.maxAppointments)
        ? Math.trunc(input.maxAppointments)
        : ENTERPRISE_QUOTA_PRESET.maxAppointments,
  };
}

function isValidUnlimitedOrPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && (value === -1 || value >= 1);
}

/**
 * Mirrors backend `validateQuotaInputs` so both client and BFF return field-level
 * `400 SYS_002` errors before calling the backend (`maxStaffs >= 1`, never `-1`;
 * other three fields `>= 1` or `-1` unlimited).
 */
export function validateQuotaInputs(raw: unknown): QuotaValidationResult {
  const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const fieldErrors: Record<string, string> = {};

  const maxStaffs = record.maxStaffs;
  if (typeof maxStaffs !== 'number' || !Number.isInteger(maxStaffs) || maxStaffs < 1) {
    fieldErrors.maxStaffs = 'Hạn ngạch nhân sự phải là số nguyên lớn hơn hoặc bằng 1.';
  }

  const dailyTicketQuota = record.dailyTicketQuota;
  if (!isValidUnlimitedOrPositiveInt(dailyTicketQuota)) {
    fieldErrors.dailyTicketQuota =
      'Hạn ngạch vé mỗi ngày phải là số nguyên >= 1 hoặc chọn Không giới hạn.';
  }

  const maxServices = record.maxServices;
  if (!isValidUnlimitedOrPositiveInt(maxServices)) {
    fieldErrors.maxServices = 'Hạn ngạch dịch vụ phải là số nguyên >= 1 hoặc chọn Không giới hạn.';
  }

  const maxAppointments = record.maxAppointments;
  if (!isValidUnlimitedOrPositiveInt(maxAppointments)) {
    fieldErrors.maxAppointments =
      'Hạn ngạch lịch hẹn phải là số nguyên >= 1 hoặc chọn Không giới hạn.';
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    data: {
      maxStaffs: maxStaffs as number,
      dailyTicketQuota: dailyTicketQuota as number,
      maxServices: maxServices as number,
      maxAppointments: maxAppointments as number,
    },
  };
}

/** Formats a quota value for read-only cells (`-1` → `Không giới hạn`). */
export function formatQuotaLimit(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return '-';
  }
  if (value === -1) {
    return 'Không giới hạn';
  }
  return value.toLocaleString('vi-VN');
}
