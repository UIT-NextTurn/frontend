import { z } from 'zod';

export const tenantStatusSchema = z.enum(['ACTIVE', 'PENDING_APPROVAL', 'SUSPENDED', 'REJECTED']);

export type TenantStatus = z.infer<typeof tenantStatusSchema>;

export const tenantQuotaResponseSchema = z.object({
  tenantId: z.string().optional(),
  maxStaffs: z.number(),
  currentActiveStaff: z.number().optional(),
  dailyTicketQuota: z.number(),
  maxServices: z.number(),
  maxAppointments: z.number(),
  updatedAt: z.string().nullable().optional(),
});

export type TenantQuotaResponse = z.infer<typeof tenantQuotaResponseSchema>;

export const tenantMonitoringRowSchema = z.object({
  id: z.string(),
  tenantCode: z.string(),
  tenantName: z.string(),
  adminEmail: z.string().nullable().optional(),
  phoneNumber: z.string().nullable().optional(),
  status: tenantStatusSchema,
  organisationId: z.string().nullable().optional(),
  rejectionReason: z.string().nullable().optional(),
  logoUrl: z.string().nullable().optional(),
  widgetApiKey: z.string().nullable().optional(),
  activeStaffCount: z.number().nullable().optional(),
  todayTicketsCount: z.number().nullable().optional(),
  quotas: tenantQuotaResponseSchema.nullable().optional(),
  createdAt: z.string().nullable().optional(),
  updatedAt: z.string().nullable().optional(),
});

export type TenantMonitoringRow = z.infer<typeof tenantMonitoringRowSchema>;

export interface ApproveWarning {
  code: 'QUOTA_ELEVATION_FAILED';
  message: string;
  retryable: boolean;
}

export const TENANT_ALREADY_PROCESSED_MESSAGE =
  'Hồ sơ đã được xử lý bởi người khác. Danh sách sẽ được làm mới.';

export const QUOTA_ELEVATION_WARNING_MESSAGE =
  'Cơ sở đã được phê duyệt nhưng chưa áp dụng được hạn ngạch chuẩn. Vui lòng thử lại.';

export const QUOTA_ELEVATION_RETRY_FAILED_MESSAGE =
  'Vẫn chưa áp dụng được hạn ngạch chuẩn. Vui lòng thử lại sau hoặc điều chỉnh thủ công.';
