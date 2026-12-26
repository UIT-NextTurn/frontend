import { z } from 'zod';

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
 * `TenantQuotaDto`, filling omitted (`undefined` / `null`) fields from
 * `ENTERPRISE_QUOTA_PRESET` so a partial object never reaches the backend.
 * Explicitly supplied non-integer or invalid values are preserved as-is so
 * `validateQuotaInputs` rejects them with `400 SYS_002` instead of silently
 * truncating or replacing them.
 */
export function normalizeTenantQuotas(
  input?: Record<string, unknown> | PartialTenantQuotaInput | null
): Record<keyof TenantQuotaDto, unknown> {
  const source =
    typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  return {
    maxStaffs:
      source.maxStaffs === undefined || source.maxStaffs === null
        ? ENTERPRISE_QUOTA_PRESET.maxStaffs
        : source.maxStaffs,
    dailyTicketQuota:
      source.dailyTicketQuota === undefined || source.dailyTicketQuota === null
        ? ENTERPRISE_QUOTA_PRESET.dailyTicketQuota
        : source.dailyTicketQuota,
    maxServices:
      source.maxServices === undefined || source.maxServices === null
        ? ENTERPRISE_QUOTA_PRESET.maxServices
        : source.maxServices,
    maxAppointments:
      source.maxAppointments === undefined || source.maxAppointments === null
        ? ENTERPRISE_QUOTA_PRESET.maxAppointments
        : source.maxAppointments,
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

function parseQuotaNumber(value: number | string): number {
  if (typeof value === 'number') {
    return value;
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return Number.NaN;
  }
  return Number(trimmed);
}

function createUnlimitedOrPositiveQuotaSchema(message: string) {
  return z
    .union([z.number(), z.string()])
    .transform(parseQuotaNumber)
    .refine((value) => isValidUnlimitedOrPositiveInt(value), { message });
}

export const tenantQuotaFormSchema = z.object({
  maxStaffs: z
    .union([z.number(), z.string()])
    .transform(parseQuotaNumber)
    .refine((value) => Number.isInteger(value) && value >= 1, {
      message: 'Hạn ngạch nhân sự phải là số nguyên lớn hơn hoặc bằng 1.',
    }),
  dailyTicketQuota: createUnlimitedOrPositiveQuotaSchema(
    'Hạn ngạch vé mỗi ngày phải là số nguyên >= 1 hoặc chọn Không giới hạn.'
  ),
  maxServices: createUnlimitedOrPositiveQuotaSchema(
    'Hạn ngạch dịch vụ phải là số nguyên >= 1 hoặc chọn Không giới hạn.'
  ),
  maxAppointments: createUnlimitedOrPositiveQuotaSchema(
    'Hạn ngạch lịch hẹn phải là số nguyên >= 1 hoặc chọn Không giới hạn.'
  ),
});

export type TenantQuotaFormInput = z.input<typeof tenantQuotaFormSchema>;
export type TenantQuotaFormOutput = z.output<typeof tenantQuotaFormSchema>;
