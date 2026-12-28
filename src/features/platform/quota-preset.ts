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

const MAX_STAFFS_ERROR = 'Hạn ngạch nhân sự phải là số nguyên lớn hơn hoặc bằng 1.';
const DAILY_TICKET_QUOTA_ERROR =
  'Hạn ngạch vé mỗi ngày phải là số nguyên >= 1 hoặc chọn Không giới hạn.';
const MAX_SERVICES_ERROR = 'Hạn ngạch dịch vụ phải là số nguyên >= 1 hoặc chọn Không giới hạn.';
const MAX_APPOINTMENTS_ERROR =
  'Hạn ngạch lịch hẹn phải là số nguyên >= 1 hoặc chọn Không giới hạn.';

function toObjectOrEmpty(value: unknown): object {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
}

function createUnlimitedOrPositiveQuotaSchema(message: string) {
  return z
    .number({ error: message })
    .int({ error: message })
    .refine((value) => value === -1 || value >= 1, { error: message });
}

const maxStaffsSchema = z
  .number({ error: MAX_STAFFS_ERROR })
  .int({ error: MAX_STAFFS_ERROR })
  .min(1, { error: MAX_STAFFS_ERROR });

const dailyTicketQuotaSchema = createUnlimitedOrPositiveQuotaSchema(DAILY_TICKET_QUOTA_ERROR);
const maxServicesSchema = createUnlimitedOrPositiveQuotaSchema(MAX_SERVICES_ERROR);
const maxAppointmentsSchema = createUnlimitedOrPositiveQuotaSchema(MAX_APPOINTMENTS_ERROR);

export const tenantQuotaSchema = z.object({
  maxStaffs: maxStaffsSchema,
  dailyTicketQuota: dailyTicketQuotaSchema,
  maxServices: maxServicesSchema,
  maxAppointments: maxAppointmentsSchema,
});

function createNormalizedQuotaFieldSchema(defaultValue: number) {
  return z
    .unknown()
    .nullish()
    .transform((value) => (value === undefined || value === null ? defaultValue : value));
}

const normalizeTenantQuotasSchema = z.preprocess(
  toObjectOrEmpty,
  z.object({
    maxStaffs: createNormalizedQuotaFieldSchema(ENTERPRISE_QUOTA_PRESET.maxStaffs),
    dailyTicketQuota: createNormalizedQuotaFieldSchema(ENTERPRISE_QUOTA_PRESET.dailyTicketQuota),
    maxServices: createNormalizedQuotaFieldSchema(ENTERPRISE_QUOTA_PRESET.maxServices),
    maxAppointments: createNormalizedQuotaFieldSchema(ENTERPRISE_QUOTA_PRESET.maxAppointments),
  })
);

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
  return normalizeTenantQuotasSchema.parse(input);
}

/**
 * Mirrors backend `validateQuotaInputs` so both client and BFF return field-level
 * `400 SYS_002` errors before calling the backend (`maxStaffs >= 1`, never `-1`;
 * other three fields `>= 1` or `-1` unlimited).
 */
export function validateQuotaInputs(raw: unknown): QuotaValidationResult {
  const result = tenantQuotaSchema.safeParse(toObjectOrEmpty(raw));
  if (result.success) {
    return { ok: true, data: result.data };
  }

  const { fieldErrors: flattened } = z.flattenError(result.error);
  const fieldErrors: Record<string, string> = {};
  for (const [key, messages] of Object.entries(flattened)) {
    const firstMessage = messages?.[0];
    if (firstMessage) {
      fieldErrors[key] = firstMessage;
    }
  }

  return { ok: false, fieldErrors };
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

function createQuotaFormFieldSchema(targetSchema: z.ZodType<number, number>, message: string) {
  return z
    .union([z.number(), z.string()], { error: message })
    .transform(parseQuotaNumber)
    .pipe(targetSchema);
}

export const tenantQuotaFormSchema = z.object({
  maxStaffs: createQuotaFormFieldSchema(maxStaffsSchema, MAX_STAFFS_ERROR),
  dailyTicketQuota: createQuotaFormFieldSchema(dailyTicketQuotaSchema, DAILY_TICKET_QUOTA_ERROR),
  maxServices: createQuotaFormFieldSchema(maxServicesSchema, MAX_SERVICES_ERROR),
  maxAppointments: createQuotaFormFieldSchema(maxAppointmentsSchema, MAX_APPOINTMENTS_ERROR),
});

export type TenantQuotaFormInput = z.input<typeof tenantQuotaFormSchema>;
export type TenantQuotaFormOutput = z.output<typeof tenantQuotaFormSchema>;
